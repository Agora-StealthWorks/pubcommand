import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { platformTx, rawPrisma, tenantDb } from "@pubcommand/db";

// Outside a request: work scheduled for after the response is dropped (Brain notes, the link job).
vi.mock("next/server", () => ({ after: () => undefined }));

const store = await import("./store");
const { regradePromosOfType } = await import("./regrade");
const { saveRegistryPublication } = await import("../ispy/registry-save");
const { clearRegistryCache, refreshPromoTypes, setStaffBucket } = await import("../promo-model/registry-links");
const { loadTrackedPredictions } = await import("../promo-model/run-brain");
const { ungradedCodeKeys } = await import("../promo-model/run-pull");

/**
 * Publication types against the local database: the seeded list (Front-end, Back-end, Pro), add / rename / regrade /
 * reorder / archive / restore with platform audits, the archive rules, saving a publication validates its type against
 * the list, a Pro publication's promos never get a front-end bucket (and are left out of the pull), and regrading
 * moves them. Creates everything it needs (types get a unique key and are deleted after).
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const suffix = randomBytes(4).toString("hex");
const S = suffix.toUpperCase();
const ids = { plan: "", org: "", brand: "", user: "", publisher: "", pro: "", front: "", promoPro: "", promoFront: "" };
const created: string[] = [];

const audits = (key: string) => platformTx((tx) => tx.platformAuditLog.findMany({ where: { targetType: "publication_type", targetId: key }, orderBy: { createdAt: "asc" }, select: { action: true, actorId: true, metadata: true } }));
const promoType = (id: string) => platformTx((tx) => tx.promo.findUniqueOrThrow({ where: { id }, select: { bucket: true, bucketSource: true } }));

describe("publication types", () => {
  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    const db = rawPrisma();
    const plan = await db.plan.create({ data: { key: `pt-${suffix}`, name: "Types test", seatLimit: 5, monthlyPriceCents: 0 } });
    const org = await db.organization.create({ data: { name: `Types House ${S}`, slug: `pt-${suffix}`, planId: plan.id, seatLimit: 5 } });
    const brand = await db.brand.create({ data: { organizationId: org.id, name: `Types Brand ${S}`, slug: `pt-${suffix}`, niche: "finance" } });
    const user = await db.user.create({ data: { email: `pt-${suffix}@example.com`, name: "Types staff" } });
    Object.assign(ids, { plan: plan.id, org: org.id, brand: brand.id, user: user.id });
    ids.publisher = (await platformTx((tx) => tx.ispyPublisher.create({ data: { name: `Types Publishing ${S}`, type: "COMPETITOR" } }))).id;
    store.clearPublicationTypesCache();
  });

  afterAll(async () => {
    await platformTx(async (tx) => {
      await tx.promoPrediction.deleteMany({ where: { orgId: ids.org } });
      await tx.promoCode.deleteMany({ where: { organizationId: ids.org } });
      await tx.promo.deleteMany({ where: { organizationId: ids.org } });
      await tx.ispyPublication.deleteMany({ where: { publisherId: ids.publisher } });
      await tx.ispyPublisher.deleteMany({ where: { id: ids.publisher } });
      await tx.publicationType.deleteMany({ where: { key: { in: created } } });
    });
    const db = rawPrisma();
    await db.brand.deleteMany({ where: { organizationId: ids.org } });
    await db.organization.deleteMany({ where: { id: ids.org } });
    await db.plan.deleteMany({ where: { id: ids.plan } });
    await db.user.deleteMany({ where: { id: ids.user } });
    store.clearPublicationTypesCache();
  });

  it("is seeded with Front-end, Back-end and Pro (its own group)", async () => {
    const types = await store.loadPublicationTypes({ fresh: true });
    const seeded = types.filter((t) => ["front_end", "back_end", "pro"].includes(t.key)).map((t) => [t.key, t.modelGroup]);
    expect(seeded).toEqual(expect.arrayContaining([["front_end", "front_end"], ["back_end", "back_end"], ["pro", "own"]]));
    expect(types.find((t) => t.key === "pro")!.label).toBe("Pro");
  });

  it("adds, renames, regrades, reorders, archives and restores a type, auditing each", async () => {
    const label = `Gold ${S}`;
    const added = await store.createPublicationType({ label, modelGroup: "own" }, ids.user);
    expect(added).toMatchObject({ ok: true });
    const key = (added as { key: string }).key;
    created.push(key);
    expect(key).toBe(`gold_${suffix}`);
    expect(await store.createPublicationType({ label: label.toLowerCase(), modelGroup: "none" }, ids.user)).toMatchObject({ ok: false, error: expect.stringContaining("already") });
    expect(await store.createPublicationType({ label: "", modelGroup: "none" }, ids.user)).toMatchObject({ ok: false });

    expect(await store.updatePublicationType(key, { label: `Platinum ${S}`, modelGroup: "back_end" }, ids.user)).toEqual({ ok: true, key, renamed: true, regraded: true });
    expect(await store.updatePublicationType(key, { label: "Pro" }, ids.user)).toMatchObject({ ok: false, error: expect.stringContaining("already a type called Pro") });
    // Front-end and Back-end: renamable, but their grading is fixed and they cannot be archived.
    expect(await store.updatePublicationType("front_end", { modelGroup: "none" }, ids.user)).toMatchObject({ ok: false });
    expect(await store.archivePublicationType("back_end", ids.user)).toMatchObject({ ok: false });

    const before = (await store.loadPublicationTypes({ fresh: true })).map((t) => t.key);
    expect(before.at(-1)).toBe(key);
    await store.reorderPublicationTypes([key, ...before.filter((k) => k !== key)], ids.user);
    expect((await store.loadPublicationTypes({ fresh: true }))[0]!.key).toBe(key);
    await store.reorderPublicationTypes(before, ids.user);
    expect((await store.loadPublicationTypes({ fresh: true })).map((t) => t.key)).toEqual(before);

    // Archive while in use: allowed, the publication keeps it, the count is returned.
    const pub = await saveRegistryPublication({ id: null, name: `Platinum Letter ${S}`, recordId: null, publisherId: ids.publisher, brandId: null, aliases: [], funnel: key }, ids.user);
    expect(pub).toMatchObject({ ok: true });
    expect(await store.archivePublicationType(key, ids.user)).toEqual({ ok: true, key, inUse: 1 });
    // Archived: no longer offered for another publication, still valid on the one that has it.
    expect(await saveRegistryPublication({ id: null, name: `Other Platinum ${S}`, recordId: null, publisherId: ids.publisher, brandId: null, aliases: [], funnel: key }, ids.user)).toMatchObject({ ok: false, error: expect.stringContaining("is not a publication type") });
    const id = (pub as { id: string }).id;
    expect(await saveRegistryPublication({ id, name: `Platinum Letter ${S}`, recordId: null, publisherId: ids.publisher, brandId: null, aliases: [], funnel: key }, ids.user)).toMatchObject({ ok: true });
    expect(await store.restorePublicationType(key, ids.user)).toEqual({ ok: true, key });

    const log = await audits(key);
    // The reorder audits name the first key of the new order: only the first one (this type first) is ours.
    expect(log.map((a) => a.action)).toEqual(["publication_type.created", "publication_type.updated", "publication_type.reordered", "publication_type.archived", "publication_type.restored"]);
    expect(log.every((a) => a.actorId === ids.user)).toBe(true);
    expect(log[1]!.metadata).toMatchObject({ label: `Platinum ${S}`, modelGroup: "back_end", previousModelGroup: "own" });
    expect(log.find((a) => a.action === "publication_type.archived")!.metadata).toEqual({ publicationsWithIt: 1 });
  });

  it("refuses a publication type that is not on the list", async () => {
    const saved = await saveRegistryPublication({ id: null, name: `Mystery Letter ${S}`, recordId: null, publisherId: ids.publisher, brandId: null, aliases: [], funnel: "mid_tier" }, ids.user);
    expect(saved).toMatchObject({ ok: false, error: expect.stringContaining("is not a publication type") });
    // Labels are accepted and stored as the key.
    const byLabel = await saveRegistryPublication({ id: null, name: `Labelled Letter ${S}`, recordId: null, publisherId: ids.publisher, brandId: null, aliases: [], funnel: "Pro" }, ids.user);
    expect(byLabel).toMatchObject({ ok: true });
    const row = await platformTx((tx) => tx.ispyPublication.findUniqueOrThrow({ where: { id: (byLabel as { id: string }).id }, select: { funnel: true } }));
    expect(row.funnel).toBe("pro");
    // The database refuses a key that is not on the list too.
    await expect(platformTx((tx) => tx.ispyPublication.update({ where: { id: (byLabel as { id: string }).id }, data: { funnel: `nope_${suffix}` } }))).rejects.toThrow();
  });

  it("never grades a Pro publication's promos as front-end, and regrading moves them", async () => {
    const pro = await saveRegistryPublication({ id: null, name: `Pro Letter ${S}`, recordId: null, publisherId: ids.publisher, brandId: null, aliases: [], code: `P${S.slice(0, 4)}`, funnel: "pro" }, ids.user);
    const front = await saveRegistryPublication({ id: null, name: `Front Letter ${S}`, recordId: null, publisherId: ids.publisher, brandId: null, aliases: [], code: `F${S.slice(0, 4)}`, funnel: "front_end" }, ids.user);
    ids.pro = (pro as { id: string }).id;
    ids.front = (front as { id: string }).id;
    clearRegistryCache();
    const t = tenantDb(ids.org);
    ids.promoPro = (await t.promo.create({ data: { organizationId: ids.org, brandId: ids.brand, title: `Pro promo ${S}`, promoType: "Front-end", bucket: "front_end", bucketSource: "staff", publicationRefId: ids.pro } })).id;
    ids.promoFront = (await t.promo.create({ data: { organizationId: ids.org, brandId: ids.brand, title: `Front promo ${S}`, promoType: "Backend", publicationRefId: ids.front } })).id;
    await t.promoCode.create({ data: { organizationId: ids.org, promoId: ids.promoPro, kind: "creative", code: `P${S.slice(0, 4)} PRO 1`, codeKey: `P${S.slice(0, 4)}PRO1` } });
    await t.promoCode.create({ data: { organizationId: ids.org, promoId: ids.promoFront, kind: "creative", code: `F${S.slice(0, 4)} FE 1`, codeKey: `F${S.slice(0, 4)}FE1` } });

    await platformTx((tx) => refreshPromoTypes(tx, [ids.promoPro, ids.promoFront], ids.user));
    expect(await promoType(ids.promoPro)).toEqual({ bucket: null, bucketSource: "publication" });
    expect(await promoType(ids.promoFront)).toEqual({ bucket: "front_end", bucketSource: "publication" });
    // The pull leaves the Pro promo's code out; the front-end one stays in.
    const ungraded = await platformTx((tx) => ungradedCodeKeys(tx));
    expect(ungraded.has(`P${S.slice(0, 4)}PRO1`)).toBe(true);
    expect(ungraded.has(`F${S.slice(0, 4)}FE1`)).toBe(false);
    // The change is audited on the promo's organization.
    const orgAudit = await platformTx((tx) => tx.auditLog.findFirst({ where: { organizationId: ids.org, action: "promo.bucket_set", targetId: ids.promoPro } }));
    expect(orgAudit?.targetType).toBe("promo");

    // A type graded with Back-end: its promos follow. (A test type, so the real Pro row is never changed.)
    const tmp = await store.createPublicationType({ label: `Silver ${S}`, modelGroup: "own" }, ids.user);
    const key = (tmp as { key: string }).key;
    created.push(key);
    await saveRegistryPublication({ id: ids.pro, name: `Pro Letter ${S}`, recordId: null, publisherId: ids.publisher, brandId: null, aliases: [], funnel: key }, ids.user);
    expect(await promoType(ids.promoPro)).toEqual({ bucket: null, bucketSource: "publication" });
    await store.updatePublicationType(key, { modelGroup: "back_end" }, ids.user);
    expect(await regradePromosOfType(key, ids.user)).toBe(1);
    expect(await promoType(ids.promoPro)).toEqual({ bucket: "back_end", bucketSource: "publication" });
    await store.updatePublicationType(key, { modelGroup: "own" }, ids.user);
    expect(await regradePromosOfType(key, ids.user)).toBe(1);
    expect(await promoType(ids.promoPro)).toEqual({ bucket: null, bucketSource: "publication" });
  });

  it("refuses a staff front-end / back-end choice on an ungraded promo and re-resolves after every write", async () => {
    // promoPro's publication now has an "own group" type (the test above): a bucket is refused, clearing is allowed.
    expect(await platformTx((tx) => setStaffBucket(tx, ids.promoPro, "front_end", ids.user))).toMatchObject({ ok: false, error: expect.stringContaining("Not graded yet") });
    expect(await promoType(ids.promoPro)).toEqual({ bucket: null, bucketSource: "publication" });
    expect(await platformTx((tx) => setStaffBucket(tx, ids.promoPro, null, ids.user))).toEqual({ ok: true, bucket: null });
    expect(await promoType(ids.promoPro)).toEqual({ bucket: null, bucketSource: "publication" });
    // A graded promo: a person's choice wins; "Not set" goes back to its publication's type.
    expect(await platformTx((tx) => setStaffBucket(tx, ids.promoFront, "back_end", ids.user))).toEqual({ ok: true, bucket: "back_end" });
    expect(await promoType(ids.promoFront)).toEqual({ bucket: "back_end", bucketSource: "staff" });
    expect(await platformTx((tx) => setStaffBucket(tx, ids.promoFront, null, ids.user))).toEqual({ ok: true, bucket: "front_end" });
    expect(await promoType(ids.promoFront)).toEqual({ bucket: "front_end", bucketSource: "publication" });
  });

  it("leaves predictions made before a publication became ungraded out of tracking", async () => {
    const prediction = (promoId: string, codeKey: string) => ({
      orgId: ids.org, promoId, codeKey, product: "PT", bucket: "front_end", copyHash: `pt-${suffix}`, modelVersion: "v1", rubricVersions: {}, readerModels: {},
      scoreFinal: 0, scoreCopy: 0, scoreProductAvg: 0, scoreH2h: 0, percentile: 0.5, band: "middle", parts: {},
    });
    const pro = await platformTx((tx) => tx.promoPrediction.create({ data: prediction(ids.promoPro, `P${S.slice(0, 4)}PRO1`) }));
    const front = await platformTx((tx) => tx.promoPrediction.create({ data: prediction(ids.promoFront, `F${S.slice(0, 4)}FE1`) }));
    const tracked = await platformTx((tx) => loadTrackedPredictions(tx, { orgId: ids.org }));
    expect(tracked.map((p) => p.id)).toEqual([front.id]);
    expect(tracked.map((p) => p.id)).not.toContain(pro.id);
    expect(tracked[0]).not.toHaveProperty("promoId");
  });

  it("returns renamed / regraded only for what changed", async () => {
    const made = await store.createPublicationType({ label: `Bronze ${S}`, modelGroup: "none" }, ids.user);
    const key = (made as { key: string }).key;
    created.push(key);
    expect(await store.updatePublicationType(key, { label: `Bronze ${S}`, modelGroup: "none" }, ids.user)).toEqual({ ok: true, key, renamed: false, regraded: false });
    expect(await store.updatePublicationType(key, { label: `Copper ${S}` }, ids.user)).toEqual({ ok: true, key, renamed: true, regraded: false });
    expect(await store.updatePublicationType(key, { modelGroup: "own" }, ids.user)).toEqual({ ok: true, key, renamed: false, regraded: true });
  });

  it("reads each Publication Setup record's registry type for the wiki", async () => {
    const t = tenantDb(ids.org);
    const record = await t.calendarPublication.create({ data: { organizationId: ids.org, brandId: ids.brand, code: `W${S.slice(0, 4)}`, name: `Wiki Pro ${S}`, slug: `wiki-pro-${suffix}` } });
    await platformTx((tx) => tx.ispyPublication.update({ where: { id: ids.front }, data: { funnel: "pro", linkedCalendarPublicationId: record.id } }));
    const { publications, types } = await store.withPublicationTypes([{ id: record.id, name: record.name }]);
    expect(publications).toEqual([{ id: record.id, name: record.name, publicationType: "pro" }]);
    expect(types.map((x) => x.key)).toEqual(expect.arrayContaining(["front_end", "back_end", "pro"]));
    await platformTx((tx) => tx.ispyPublication.update({ where: { id: ids.front }, data: { linkedCalendarPublicationId: null } }));
    await t.calendarPublication.deleteMany({ where: { id: record.id } });
  });
});
