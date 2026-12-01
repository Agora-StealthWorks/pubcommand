import { randomBytes, randomUUID } from "node:crypto";
import { execSync } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { platformTx } from "./entitlements";
import { tenantDb, tenantModelNames, TenantIsolationError } from "./tenant";

/**
 * Promo Model v1 tables: organization tables are tenant-isolated, platform tables are platform_only,
 * predictions are frozen, readings are immutable, frozen 30-day pulls never change, one production version.
 * Creates everything it needs (no seed data).
 */

const databaseUrl = process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";
process.env.DATABASE_URL = databaseUrl;

describe("Promo Model tables", () => {
  const db = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  const suffix = randomBytes(4).toString("hex");
  const orgs: { id: string; brandId: string; promoId: string }[] = [];
  const role = `pubcommand_promo_model_${suffix}`;
  let planId = "";
  const versionIds = [`test-${suffix}-a`, `test-${suffix}-b`];

  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", {
      cwd: new URL("..", import.meta.url).pathname,
      env: process.env,
      stdio: "inherit",
    });
    planId = (await db.plan.create({ data: { key: `pm-${suffix}`, name: "PM", seatLimit: 2 } })).id;
    for (const name of ["a", "b"]) {
      const org = await db.organization.create({ data: { name: `PM ${name}`, slug: `pm-${name}-${suffix}`, planId, seatLimit: 2 } });
      const brand = await db.brand.create({ data: { organizationId: org.id, name: "Brand", slug: `pm-${name}` } });
      const promo = await db.promo.create({ data: { organizationId: org.id, brandId: brand.id, title: `Promo ${name}` } });
      orgs.push({ id: org.id, brandId: brand.id, promoId: promo.id });
    }
  });

  afterAll(async () => {
    await db.organization.deleteMany({ where: { id: { in: orgs.map((org) => org.id) } } });
    await db.plan.deleteMany({ where: { id: planId } });
    await platformTx(async (tx) => {
      await tx.promoModelVersion.deleteMany({ where: { id: { in: versionIds } } });
      await tx.promoPrediction.deleteMany({ where: { copyHash: `hash-${suffix}` } });
      await tx.promoReading.deleteMany({ where: { copyHash: `hash-${suffix}` } });
      await tx.promoPull.deleteMany({ where: { codeKey: { startsWith: `T${suffix.toUpperCase()}` } } });
    });
    await db.$executeRawUnsafe(`DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${role}') THEN EXECUTE 'REVOKE ALL ON ALL TABLES IN SCHEMA public FROM ${role}'; EXECUTE 'REVOKE ALL ON SCHEMA public FROM ${role}'; EXECUTE 'REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM ${role}'; EXECUTE 'DROP ROLE ${role}'; END IF; END $$;`);
    await db.$disconnect();
  });

  it("registers the organization tables on the tenant client, and not the platform tables", () => {
    const names = tenantModelNames();
    expect(names).toEqual(expect.arrayContaining(["PromoCode", "PromoVersion", "CopyLabComparison"]));
    for (const model of ["PromoPull", "PromoReading", "PromoPrediction", "PromoModelVersion", "PromoModelExperiment"]) {
      expect(names).not.toContain(model);
    }
  });

  it("keeps promo codes inside their organization", async () => {
    const [a, b] = orgs as [(typeof orgs)[0], (typeof orgs)[0]];
    await tenantDb(a.id).promoCode.create({ data: { organizationId: a.id, promoId: a.promoId, kind: "creative", code: "abc-1", codeKey: "ABC1" } });
    await tenantDb(b.id).promoCode.create({ data: { organizationId: b.id, promoId: b.promoId, kind: "creative", code: "XYZ 2", codeKey: "XYZ2" } });
    expect((await tenantDb(a.id).promoCode.findMany()).map((row) => row.codeKey)).toEqual(["ABC1"]);
    expect((await tenantDb(b.id).promoCode.updateMany({ where: { codeKey: "ABC1" }, data: { code: "stolen" } })).count).toBe(0);
    await expect(
      tenantDb(a.id).promoCode.create({ data: { organizationId: b.id, promoId: b.promoId, kind: "alias", code: "x", codeKey: "X" } }),
    ).rejects.toBeInstanceOf(TenantIsolationError);
    // The same code twice on one promo is refused.
    await expect(
      tenantDb(a.id).promoCode.create({ data: { organizationId: a.id, promoId: a.promoId, kind: "creative", code: "ABC 1", codeKey: "ABC1" } }),
    ).rejects.toThrow();
  });

  it("row-level security hides other organizations' codes and every platform table, even in raw SQL", async () => {
    const [a] = orgs as [(typeof orgs)[0]];
    await db.$executeRawUnsafe(`CREATE ROLE ${role} NOLOGIN NOSUPERUSER NOBYPASSRLS`);
    await db.$executeRawUnsafe(`GRANT USAGE ON SCHEMA public TO ${role}`);
    await db.$executeRawUnsafe(`GRANT SELECT ON ALL TABLES IN SCHEMA public TO ${role}`);
    await db.$executeRawUnsafe(`GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO ${role}`);
    await platformTx((tx) =>
      tx.promoPull.create({
        data: { codeKey: `T${suffix.toUpperCase()}RLS`, creativeCode: "x", bucket: "front_end", pull: 0.1, pullRank: 0.5, lists: 3, firstSale: new Date("2026-01-01"), windowEnd: new Date("2026-01-30") },
      }),
    );
    const counts = (bypass: boolean) =>
      db.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`SET LOCAL ROLE ${role}`);
        await tx.$executeRaw`SELECT set_config('app.current_org_id', ${a.id}, true)`;
        if (bypass) await tx.$executeRaw`SELECT set_config('app.bypass_rls', 'on', true)`;
        const codes = await tx.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*)::bigint AS n FROM promo_codes WHERE organization_id IN ('${orgs[0]!.id}', '${orgs[1]!.id}')`);
        const pulls = await tx.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*)::bigint AS n FROM promo_pulls WHERE code_key = 'T${suffix.toUpperCase()}RLS'`);
        return { codes: Number(codes[0]!.n), pulls: Number(pulls[0]!.n) };
      });
    expect(await counts(false)).toEqual({ codes: 1, pulls: 0 });
    expect(await counts(true)).toEqual({ codes: 2, pulls: 1 });
  });

  it("keeps a promo's registry gurus (promo_gurus) inside its organization; the review list is platform only", async () => {
    const [a, b] = orgs as [(typeof orgs)[0], (typeof orgs)[0]];
    const guru = await platformTx((tx) => tx.ispyGuru.create({ data: { name: `RLS Guru ${suffix}` } }));
    try {
      expect(tenantModelNames()).toContain("PromoGuru");
      expect(tenantModelNames()).not.toContain("RegistryLinkReview");
      await tenantDb(a.id).promoGuru.create({ data: { organizationId: a.id, promoId: a.promoId, guruId: guru.id } });
      await tenantDb(b.id).promoGuru.create({ data: { organizationId: b.id, promoId: b.promoId, guruId: guru.id, role: "copywriter" } });
      expect((await tenantDb(a.id).promoGuru.findMany()).map((row) => row.promoId)).toEqual([a.promoId]);
      expect((await tenantDb(b.id).promoGuru.deleteMany({ where: { promoId: a.promoId } })).count).toBe(0);
      await expect(tenantDb(a.id).promoGuru.create({ data: { organizationId: b.id, promoId: b.promoId, guruId: guru.id } })).rejects.toBeInstanceOf(TenantIsolationError);
      // One link per promo and guru; the role is guru or copywriter.
      await expect(tenantDb(a.id).promoGuru.create({ data: { organizationId: a.id, promoId: a.promoId, guruId: guru.id } })).rejects.toThrow();
      await expect(platformTx((tx) => tx.promoGuru.updateMany({ where: { guruId: guru.id }, data: { role: "editor" } }))).rejects.toThrow();
      await platformTx((tx) => tx.registryLinkReview.create({ data: { entityType: "guru", promoId: a.promoId, orgId: a.id, rawText: `Someone ${suffix}` } }));

      const gRole = `${role}_g`;
      await db.$executeRawUnsafe(`CREATE ROLE ${gRole} NOLOGIN NOSUPERUSER NOBYPASSRLS`);
      try {
        await db.$executeRawUnsafe(`GRANT USAGE ON SCHEMA public TO ${gRole}`);
        await db.$executeRawUnsafe(`GRANT SELECT ON promo_gurus, registry_link_reviews TO ${gRole}`);
        await db.$executeRawUnsafe(`GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO ${gRole}`);
        const counts = (bypass: boolean) =>
          db.$transaction(async (tx) => {
            await tx.$executeRawUnsafe(`SET LOCAL ROLE ${gRole}`);
            await tx.$executeRaw`SELECT set_config('app.current_org_id', ${a.id}, true)`;
            if (bypass) await tx.$executeRaw`SELECT set_config('app.bypass_rls', 'on', true)`;
            const gurus = await tx.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*)::bigint AS n FROM promo_gurus WHERE guru_id = '${guru.id}'`);
            const reviews = await tx.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*)::bigint AS n FROM registry_link_reviews WHERE promo_id = '${a.promoId}'`);
            return { gurus: Number(gurus[0]!.n), reviews: Number(reviews[0]!.n) };
          });
        expect(await counts(false)).toEqual({ gurus: 1, reviews: 0 });
        expect(await counts(true)).toEqual({ gurus: 2, reviews: 1 });
      } finally {
        await db.$executeRawUnsafe(`REVOKE ALL ON ALL TABLES IN SCHEMA public FROM ${gRole}`);
        await db.$executeRawUnsafe(`REVOKE ALL ON SCHEMA public FROM ${gRole}`);
        await db.$executeRawUnsafe(`REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM ${gRole}`);
        await db.$executeRawUnsafe(`DROP ROLE ${gRole}`);
      }
    } finally {
      await platformTx((tx) => tx.ispyGuru.deleteMany({ where: { id: guru.id } }));
    }
  });

  it("freezes a prediction except for filling in its pull rank once", async () => {
    const prediction = await platformTx((tx) =>
      tx.promoPrediction.create({
        data: {
          orgId: orgs[0]!.id,
          promoId: orgs[0]!.promoId,
          codeKey: "ABC1",
          product: "XAI",
          bucket: "front_end",
          copyHash: `hash-${suffix}`,
          modelVersion: "v1",
          rubricVersions: { r1: "1" },
          readerModels: { r1: "model" },
          scoreFinal: 1,
          scoreCopy: 1,
          scoreProductAvg: 0,
          scoreH2h: 0,
          percentile: 0.8,
          band: "high",
          parts: {},
          readingIds: [randomUUID()],
        },
      }),
    );
    await expect(platformTx((tx) => tx.promoPrediction.update({ where: { id: prediction.id }, data: { scoreFinal: 2 } }))).rejects.toThrow(/frozen/);
    await expect(platformTx((tx) => tx.promoPrediction.update({ where: { id: prediction.id }, data: { band: "low", pullRank: 0.4 } }))).rejects.toThrow(/frozen/);
    const filled = await platformTx((tx) => tx.promoPrediction.update({ where: { id: prediction.id }, data: { pullRank: 0.7, pullMeasuredAt: new Date() } }));
    expect(filled.pullRank).toBe(0.7);
    await expect(platformTx((tx) => tx.promoPrediction.update({ where: { id: prediction.id }, data: { pullRank: 0.9 } }))).rejects.toThrow(/once/);
  });

  it("never changes a reading or a frozen 30-day pull", async () => {
    const reading = await platformTx((tx) =>
      tx.promoReading.create({ data: { copyHash: `hash-${suffix}`, part: "r1", rubricVersion: "1", readerModel: "m", answers: { q1: 3 } } }),
    );
    await expect(platformTx((tx) => tx.promoReading.update({ where: { id: reading.id }, data: { answers: { q1: 5 } } }))).rejects.toThrow(/immutable/);
    const frozen = await platformTx((tx) =>
      tx.promoPull.create({
        data: { codeKey: `T${suffix.toUpperCase()}F`, creativeCode: "x", bucket: "back_end", pull: 0.2, pullRank: 0.6, lists: 4, firstSale: new Date("2026-01-01"), windowEnd: new Date("2026-01-30"), kind: "frozen30" },
      }),
    );
    await expect(platformTx((tx) => tx.promoPull.update({ where: { id: frozen.id }, data: { pull: 1 } }))).rejects.toThrow(/never updated/);
  });

  it("allows at most one production model version", async () => {
    const [first, second] = versionIds as [string, string];
    // Another production version may already exist locally: retire nothing, just check the rule on ours.
    const existing = await platformTx((tx) => tx.promoModelVersion.count({ where: { status: "production" } }));
    await platformTx((tx) => tx.promoModelVersion.create({ data: { id: first, status: existing ? "candidate" : "production", config: {} } }));
    await platformTx((tx) => tx.promoModelVersion.create({ data: { id: second, status: "candidate", config: {} } }));
    if (!existing) {
      await expect(platformTx((tx) => tx.promoModelVersion.update({ where: { id: second }, data: { status: "production" } }))).rejects.toThrow();
    } else {
      await expect(platformTx((tx) => tx.promoModelVersion.update({ where: { id: first }, data: { status: "production" } }))).rejects.toThrow();
    }
    await expect(platformTx((tx) => tx.promoModelVersion.create({ data: { id: `${second}-x`, status: "live", config: {} } }))).rejects.toThrow();
  });
});
