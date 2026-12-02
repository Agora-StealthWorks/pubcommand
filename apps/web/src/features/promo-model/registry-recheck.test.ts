import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { appendPlatformAudit, platformTx, rawPrisma, tenantDb } from "@pubcommand/db";
import { clearRegistryCache, loadRegistryIndex, recheckOpenReviews, resolvePublisher, runLinkRegistry } from "./registry-links";

/**
 * Publications → Unlinked promo fields, re-checked against the registry as it is now: a brand's name links its
 * publisher, an old name of a merged publisher links the publisher it was merged into, links a person set are never
 * touched, and a dry run writes nothing. Creates its own organization, promos and registry records; the re-checks are
 * limited to this test's names (`texts`), so other data in the database is never touched.
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const suffix = randomBytes(4).toString("hex");
const S = suffix.toUpperCase();
const ids = { org: "", plan: "", brand: "", publisher: "", old: "", registryBrand: "", publication: "", guru: "" };
const promoIds: Record<string, string> = {};
const BRAND = `Money Desk ${S}`;
const OLD = `Old Press ${S}`;
const texts = [BRAND, OLD, `Nobody ${S}`];

describe("re-checking unlinked promo fields", () => {
  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    const db = rawPrisma();
    const plan = await db.plan.create({ data: { key: `rr-${suffix}`, name: "Recheck test", seatLimit: 5, monthlyPriceCents: 0 } });
    const org = await db.organization.create({ data: { name: `RR ${suffix}`, slug: `rr-${suffix}`, planId: plan.id, seatLimit: 5 } });
    const brand = await db.brand.create({ data: { organizationId: org.id, name: "Test Trader", slug: `rr-${suffix}`, niche: "finance" } });
    Object.assign(ids, { org: org.id, plan: plan.id, brand: brand.id });
    await platformTx(async (tx) => {
      ids.publisher = (await tx.ispyPublisher.create({ data: { name: `Keeper House ${S}`, type: "COMPETITOR" } })).id;
      // A publisher merged into the keeper earlier (soft-deleted; the merge is in the platform audit).
      ids.old = (await tx.ispyPublisher.create({ data: { name: OLD, type: "COMPETITOR", deletedAt: new Date() } })).id;
      ids.registryBrand = (await tx.ispyBrand.create({ data: { publisherId: ids.publisher, name: BRAND } })).id;
      ids.publication = (await tx.ispyPublication.create({ data: { publisherId: ids.publisher, name: `Desk Letter ${S}` } })).id;
      ids.guru = (await tx.ispyGuru.create({ data: { name: `Desk Guru ${S}`, publisherId: ids.publisher } })).id;
    });
    await appendPlatformAudit({ action: "ispy.publisher.merged", targetType: "ispy_publisher", targetId: ids.old, metadata: { into: ids.publisher, fromName: OLD, why: "test" } });
    clearRegistryCache();
    const t = tenantDb(org.id);
    const make = async (key: string, data: Record<string, unknown>) => {
      promoIds[key] = (await t.promo.create({ data: { organizationId: org.id, brandId: brand.id, title: `${key} ${suffix}`, ...data } })).id;
    };
    await make("brand", {});
    await make("old", {});
    await make("staff", { registryLinkSource: "staff" });
    await make("nobody", {});
    // Review rows as the link job opened them before the brand record existed / when the old name no longer matched.
    await platformTx((tx) =>
      tx.registryLinkReview.createMany({
        data: [
          { entityType: "publisher", promoId: promoIds.brand!, orgId: org.id, rawText: BRAND },
          { entityType: "publisher", promoId: promoIds.old!, orgId: org.id, rawText: OLD },
          { entityType: "publisher", promoId: promoIds.staff!, orgId: org.id, rawText: BRAND },
          { entityType: "publisher", promoId: promoIds.nobody!, orgId: org.id, rawText: `Nobody ${S}` },
        ],
      }),
    );
  });

  afterAll(async () => {
    await rawPrisma().organization.deleteMany({ where: { id: ids.org } });
    await rawPrisma().plan.deleteMany({ where: { id: ids.plan } });
    await platformTx(async (tx) => {
      await tx.ispyGuru.deleteMany({ where: { id: ids.guru } });
      await tx.ispyPublisher.deleteMany({ where: { id: { in: [ids.publisher, ids.old] } } });
    });
    clearRegistryCache();
  });

  const read = (id: string) => platformTx((tx) => tx.promo.findUniqueOrThrow({ where: { id }, select: { publisherRefId: true, registryLinkSource: true } }));
  const status = async (id: string) => (await platformTx((tx) => tx.registryLinkReview.findFirstOrThrow({ where: { promoId: id }, select: { status: true } }))).status;

  it("the registry index knows the brand and the merged publisher's old name", async () => {
    const index = await loadRegistryIndex({ fresh: true });
    expect(resolvePublisher(index, BRAND).id).toBe(ids.publisher);
    expect(resolvePublisher(index, OLD.toLowerCase()).id).toBe(ids.publisher);
  });

  it("a dry run counts what would link and writes nothing", async () => {
    const r = await recheckOpenReviews({ dryRun: true, texts });
    expect(r).toMatchObject({ dryRun: true, reviews: 4, resolved: 2, promosLinked: 2, publishersLinked: 2, skippedStaff: 1 });
    expect(r.examples.map((e) => e.text).sort()).toEqual([BRAND, OLD].sort());
    for (const key of ["brand", "old", "staff", "nobody"]) {
      expect(await status(promoIds[key]!)).toBe("open");
      expect((await read(promoIds[key]!)).publisherRefId).toBeNull();
    }
  });

  it("links the promo, closes the row, audits it, and leaves staff links and unmatched text alone", async () => {
    const r = await recheckOpenReviews({ texts, via: "test" });
    expect(r).toMatchObject({ dryRun: false, resolved: 2, promosLinked: 2, skippedStaff: 1 });
    expect(await read(promoIds.brand!)).toEqual({ publisherRefId: ids.publisher, registryLinkSource: "auto" });
    expect(await read(promoIds.old!)).toEqual({ publisherRefId: ids.publisher, registryLinkSource: "auto" });
    expect(await status(promoIds.brand!)).toBe("linked");
    expect(await status(promoIds.old!)).toBe("linked");
    expect(await read(promoIds.staff!)).toEqual({ publisherRefId: null, registryLinkSource: "staff" });
    expect(await status(promoIds.staff!)).toBe("open");
    expect(await status(promoIds.nobody!)).toBe("open");
    const audits = await tenantDb(ids.org).auditLog.findMany({ where: { action: "promo.registry_linked", targetId: { in: [promoIds.brand!, promoIds.old!] } } });
    expect(audits).toHaveLength(2);
    // A second run finds nothing more.
    expect(await recheckOpenReviews({ texts })).toMatchObject({ reviews: 2, resolved: 0 });
  });

  it("the link job now links promo text that names a brand", async () => {
    const t = tenantDb(ids.org);
    const promo = await t.promo.create({ data: { organizationId: ids.org, brandId: ids.brand, title: `typed ${suffix}`, publisher: BRAND.toLowerCase() } });
    await runLinkRegistry({ promoIds: [promo.id] });
    expect((await read(promo.id)).publisherRefId).toBe(ids.publisher);
    expect(await platformTx((tx) => tx.registryLinkReview.count({ where: { promoId: promo.id } }))).toBe(0);
  });
});
