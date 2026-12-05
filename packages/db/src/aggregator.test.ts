import { randomBytes } from "node:crypto";
import { execSync } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { platformTx } from "./entitlements";
import { tenantDb, tenantModelNames, TenantIsolationError } from "./tenant";

/**
 * Content Aggregator: every feed table is tenant-isolated (RLS + tenantDb), and the Content Library is platform-only
 * (no organization can read it, even in raw SQL). Creates everything it needs (no seed data).
 */

const databaseUrl = process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";
process.env.DATABASE_URL = databaseUrl;

describe("Content Aggregator tables", () => {
  const db = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  const suffix = randomBytes(4).toString("hex");
  const role = `pubcommand_aggregator_${suffix}`;
  const orgs: { id: string; brandId: string; userId: string }[] = [];
  let planId = "";
  const ref = `test-${suffix}`;

  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("..", import.meta.url).pathname, env: process.env, stdio: "inherit" });
    planId = (await db.plan.create({ data: { key: `agg-${suffix}`, name: "Agg", seatLimit: 2 } })).id;
    for (const name of ["a", "b"]) {
      const org = await db.organization.create({ data: { name: `Agg ${name}`, slug: `agg-${name}-${suffix}`, planId, seatLimit: 2 } });
      const brand = await db.brand.create({ data: { organizationId: org.id, name: "Brand", slug: `agg-${name}` } });
      const user = await db.user.create({ data: { email: `agg-${name}-${suffix}@example.com` } });
      orgs.push({ id: org.id, brandId: brand.id, userId: user.id });
    }
  });

  afterAll(async () => {
    await db.organization.deleteMany({ where: { id: { in: orgs.map((o) => o.id) } } });
    await db.user.deleteMany({ where: { id: { in: orgs.map((o) => o.userId) } } });
    await db.plan.deleteMany({ where: { id: planId } });
    await platformTx((tx) => tx.contentLibraryNote.deleteMany({ where: { originRef: ref } }));
    await db.$executeRawUnsafe(
      `DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${role}') THEN EXECUTE 'REVOKE ALL ON ALL TABLES IN SCHEMA public FROM ${role}'; EXECUTE 'REVOKE ALL ON SCHEMA public FROM ${role}'; EXECUTE 'REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM ${role}'; EXECUTE 'DROP ROLE ${role}'; END IF; END $$;`,
    );
    await db.$disconnect();
  });

  it("puts the feed tables on the tenant client, and not the Content Library", () => {
    const names = tenantModelNames();
    expect(names).toEqual(expect.arrayContaining(["AggregatorFeed", "AggregatorArticle", "AggregatorSource", "AggregatorLogin", "AggregatorSettings", "AggregatorAsset"]));
    expect(names).not.toContain("ContentLibraryNote");
  });

  it("keeps feeds and articles inside their organization", async () => {
    const [a, b] = orgs as [(typeof orgs)[0], (typeof orgs)[0]];
    const feed = await tenantDb(a.id).aggregatorFeed.create({ data: { organizationId: a.id, brandId: a.brandId, ownerId: a.userId, name: "A feed", topic: "uranium" } });
    await tenantDb(a.id).aggregatorArticle.create({ data: { organizationId: a.id, feedId: feed.id, url: "https://example.com/a", title: "A story", status: "READY" } });
    expect(await tenantDb(b.id).aggregatorFeed.count()).toBe(0);
    expect(await tenantDb(b.id).aggregatorArticle.count()).toBe(0);
    expect((await tenantDb(b.id).aggregatorFeed.updateMany({ where: { id: feed.id }, data: { name: "stolen" } })).count).toBe(0);
    await expect(tenantDb(a.id).aggregatorFeed.create({ data: { organizationId: b.id, brandId: b.brandId, ownerId: b.userId, name: "x", topic: "x" } })).rejects.toBeInstanceOf(TenantIsolationError);
    // The database refuses a link from one organization's record to another's feed, even without RLS.
    await expect(db.researchProject.create({ data: { organizationId: b.id, brandId: b.brandId, ownerId: b.userId, name: "cross", feedId: feed.id } })).rejects.toThrow();
    // One article per URL per feed.
    await expect(tenantDb(a.id).aggregatorArticle.create({ data: { organizationId: a.id, feedId: feed.id, url: "https://example.com/a", title: "Again" } })).rejects.toThrow();
  });

  it("row-level security hides other organizations' feeds and the whole Content Library, even in raw SQL", async () => {
    const [a] = orgs as [(typeof orgs)[0]];
    await platformTx((tx) => tx.contentLibraryNote.create({ data: { kind: "article", title: "Note", body: "Body", originRef: ref } }));
    await db.$executeRawUnsafe(`CREATE ROLE ${role} NOLOGIN NOSUPERUSER NOBYPASSRLS`);
    await db.$executeRawUnsafe(`GRANT USAGE ON SCHEMA public TO ${role}`);
    await db.$executeRawUnsafe(`GRANT SELECT ON ALL TABLES IN SCHEMA public TO ${role}`);
    await db.$executeRawUnsafe(`GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO ${role}`);
    const counts = (orgId: string, bypass: boolean) =>
      db.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`SET LOCAL ROLE ${role}`);
        await tx.$executeRaw`SELECT set_config('app.current_org_id', ${orgId}, true)`;
        if (bypass) await tx.$executeRaw`SELECT set_config('app.bypass_rls', 'on', true)`;
        const feeds = await tx.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*)::bigint AS n FROM aggregator_feeds WHERE organization_id = '${a.id}'`);
        const notes = await tx.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*)::bigint AS n FROM content_library_notes WHERE origin_ref = '${ref}'`);
        return { feeds: Number(feeds[0]!.n), notes: Number(notes[0]!.n) };
      });
    expect(await counts(a.id, false)).toEqual({ feeds: 1, notes: 0 });
    expect(await counts(orgs[1]!.id, false)).toEqual({ feeds: 0, notes: 0 });
    expect(await counts(a.id, true)).toEqual({ feeds: 1, notes: 1 });
  });

  it("marks research projects Promo by default, and Editorial on request", async () => {
    const [a] = orgs as [(typeof orgs)[0]];
    const promo = await tenantDb(a.id).researchProject.create({ data: { organizationId: a.id, brandId: a.brandId, ownerId: a.userId, name: "P" } });
    const editorial = await tenantDb(a.id).researchProject.create({ data: { organizationId: a.id, brandId: a.brandId, ownerId: a.userId, name: "E", kind: "EDITORIAL" } });
    const rows = await tenantDb(a.id).researchProject.findMany({ where: { id: { in: [promo.id, editorial.id] } }, select: { id: true, kind: true } });
    expect(new Map(rows.map((r) => [r.id, r.kind]))).toEqual(new Map([[promo.id, "PROMO"], [editorial.id, "EDITORIAL"]]));
  });
});
