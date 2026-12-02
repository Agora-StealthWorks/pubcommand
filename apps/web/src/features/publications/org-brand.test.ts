import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { platformTx, rawPrisma } from "@pubcommand/db";

// Outside a request: work scheduled for after the response is dropped (Brain notes).
vi.mock("next/server", () => ({ after: () => undefined }));

const { applyRegistryBrandLink, ensureOrgBrandForRegistryBrand, onOrgBrandCreated, onOrgBrandDeleted, onOrgBrandRenamed, orgBrandRecordIds, renameOrgBrandOf, syncRegistryBrandsToOrganizations } = await import("./org-brand");
const { bulkRemove } = await import("./bulk");
const { quickAddBrand } = await import("./quick-add");

/**
 * A brand added in the console (Publications registry) under a publisher linked to an organization becomes a brand of
 * that organization: an existing same-named brand is linked, otherwise one is made with its General workspace; nothing
 * happens for unlinked publishers or brands that are already linked. Creates everything it needs; no seed data.
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const suffix = randomBytes(4).toString("hex");
const S = suffix.toUpperCase();
const ids = { plan: "", org: "", existing: "", user: "", linked: "", loose: "" };

describe("registry brands reach their organization", () => {
  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    const db = rawPrisma();
    const plan = await db.plan.create({ data: { key: `ob-${suffix}`, name: "Org brand test", seatLimit: 5, monthlyPriceCents: 0 } });
    const org = await db.organization.create({ data: { name: `Brand House ${S}`, slug: `ob-${suffix}`, planId: plan.id, seatLimit: 5 } });
    const existing = await db.brand.create({ data: { organizationId: org.id, name: `Existing Brand ${S}`, slug: `existing-${suffix}`, niche: "health" } });
    const user = await db.user.create({ data: { email: `ob-${suffix}@example.com`, name: "Brand staff" } });
    Object.assign(ids, { plan: plan.id, org: org.id, existing: existing.id, user: user.id });
    await platformTx(async (tx) => {
      ids.linked = (await tx.ispyPublisher.create({ data: { name: `Linked Publishing ${S}`, type: "INTERNAL", feed: "FINPUB", linkedOrganizationId: org.id } })).id;
      ids.loose = (await tx.ispyPublisher.create({ data: { name: `Loose Publishing ${S}`, type: "COMPETITOR" } })).id;
    });
  });

  afterAll(async () => {
    await platformTx(async (tx) => {
      await tx.ispyPublisher.deleteMany({ where: { id: { in: [ids.linked, ids.loose] } } });
    });
    const db = rawPrisma();
    await db.organization.deleteMany({ where: { id: ids.org } });
    await db.plan.deleteMany({ where: { id: ids.plan } });
    await db.user.deleteMany({ where: { id: ids.user } });
  });

  it("quick add makes the organization's brand, with its General workspace, and links the registry brand to it", async () => {
    const added = await quickAddBrand({ name: `Money Letters ${S}`, publisherId: ids.linked }, ids.user);
    expect(added.ok).toBe(true);
    if (!added.ok) return;
    expect(added.notice).toMatch(/organization's brands/);
    const row = await platformTx((tx) => tx.ispyBrand.findUniqueOrThrow({ where: { id: added.id }, select: { linkedBrandId: true } }));
    const brand = await platformTx((tx) => tx.brand.findUniqueOrThrow({ where: { id: row.linkedBrandId! }, select: { organizationId: true, name: true, niche: true, workspaces: { select: { slug: true } } } }));
    expect(brand.organizationId).toBe(ids.org);
    expect(brand.name).toBe(`Money Letters ${S}`);
    // The organization's other brands set the niche.
    expect(brand.niche).toBe("health");
    expect(brand.workspaces.map((w) => w.slug)).toEqual(["general"]);
    const audit = await platformTx((tx) => tx.auditLog.findFirst({ where: { organizationId: ids.org, action: "brand.created", targetId: row.linkedBrandId! }, select: { targetType: true } }));
    expect(audit?.targetType).toBe("brand");
  });

  it("links an existing organization brand with the same name instead of making a second one", async () => {
    const made = await platformTx((tx) => tx.ispyBrand.create({ data: { publisherId: ids.linked, name: `existing brand ${S}` }, select: { id: true } }));
    const result = await ensureOrgBrandForRegistryBrand(made.id, ids.user);
    expect(result).toMatchObject({ status: "linked", brandId: ids.existing });
    expect(await platformTx((tx) => tx.brand.count({ where: { organizationId: ids.org, name: { contains: "xisting" } } }))).toBe(1);
    // Another registry brand with the same name does not take the organization's brand from it.
    const twin = await platformTx((tx) => tx.ispyBrand.create({ data: { publisherId: ids.linked, name: `Existing Brand ${S}` }, select: { id: true } }));
    expect((await ensureOrgBrandForRegistryBrand(twin.id, ids.user)).status).toBe("skipped");
  });

  it("leaves brands of a publisher with no organization alone, and is idempotent", async () => {
    const loose = await platformTx((tx) => tx.ispyBrand.create({ data: { publisherId: ids.loose, name: `Loose Brand ${S}` }, select: { id: true } }));
    expect((await ensureOrgBrandForRegistryBrand(loose.id, ids.user)).status).toBe("skipped");
    const before = await platformTx((tx) => tx.brand.count({ where: { organizationId: ids.org } }));
    const sweep = await syncRegistryBrandsToOrganizations(ids.user, { publisherId: ids.linked });
    expect(sweep.created + sweep.linked).toBe(0);
    expect(await platformTx((tx) => tx.brand.count({ where: { organizationId: ids.org } }))).toBe(before);
  });

  it("the sweep picks up a brand added before the fix", async () => {
    const old = await platformTx((tx) => tx.ispyBrand.create({ data: { publisherId: ids.linked, name: `Old Brand ${S}` }, select: { id: true } }));
    const sweep = await syncRegistryBrandsToOrganizations(null, { publisherId: ids.linked });
    expect(sweep.created).toBe(1);
    const row = await platformTx((tx) => tx.ispyBrand.findUniqueOrThrow({ where: { id: old.id }, select: { linkedBrandId: true } }));
    expect(row.linkedBrandId).toBeTruthy();
  });

  it("a brand made in organization Settings gets its registry brand under the organization's publisher", async () => {
    const brand = await rawPrisma().brand.create({ data: { organizationId: ids.org, name: `Settings Brand ${S}`, slug: `settings-${suffix}` } });
    await onOrgBrandCreated(ids.org, brand.id, ids.user);
    const reg = await platformTx((tx) => tx.ispyBrand.findFirst({ where: { linkedBrandId: brand.id, deletedAt: null }, select: { publisherId: true } }));
    expect(reg?.publisherId).toBe(ids.linked);
  });

  it("renames follow both ways, keeping the old name as an alias", async () => {
    const brand = await rawPrisma().brand.create({ data: { organizationId: ids.org, name: `Rename Me ${S}`, slug: `rename-${suffix}` } });
    await onOrgBrandCreated(ids.org, brand.id, ids.user);
    await rawPrisma().brand.update({ where: { id: brand.id }, data: { name: `Renamed ${S}` } });
    await onOrgBrandRenamed(brand.id, `Renamed ${S}`, ids.user);
    const reg = await platformTx((tx) => tx.ispyBrand.findFirstOrThrow({ where: { linkedBrandId: brand.id }, select: { id: true, name: true, aliases: true } }));
    expect(reg.name).toBe(`Renamed ${S}`);
    expect(reg.aliases).toContain(`Rename Me ${S}`);
    await platformTx((tx) => renameOrgBrandOf(tx, reg.id, `Console Name ${S}`));
    expect((await rawPrisma().brand.findUniqueOrThrow({ where: { id: brand.id } })).name).toBe(`Console Name ${S}`);
  });

  it("an unlink by staff sticks: the automatic link leaves it alone until staff link it again", async () => {
    const reg = await platformTx((tx) => tx.ispyBrand.create({ data: { publisherId: ids.linked, name: `Sticky ${S}` }, select: { id: true } }));
    const first = await ensureOrgBrandForRegistryBrand(reg.id, ids.user);
    expect(first.status).toBe("created");
    expect((await platformTx((tx) => applyRegistryBrandLink(tx, reg.id, null))).ok).toBe(true);
    expect((await ensureOrgBrandForRegistryBrand(reg.id, ids.user)).status).toBe("skipped");
    if (first.status !== "created") return;
    expect((await platformTx((tx) => applyRegistryBrandLink(tx, reg.id, first.brandId))).ok).toBe(true);
    const row = await platformTx((tx) => tx.ispyBrand.findUniqueOrThrow({ where: { id: reg.id }, select: { linkedBrandId: true } }));
    expect(row.linkedBrandId).toBe(first.brandId);
  });

  it("deleting the organization brand clears registry links and does not make it again", async () => {
    const reg = await platformTx((tx) => tx.ispyBrand.create({ data: { publisherId: ids.linked, name: `Doomed ${S}` }, select: { id: true } }));
    const made = await ensureOrgBrandForRegistryBrand(reg.id, ids.user);
    if (made.status !== "created") throw new Error("expected a new brand");
    const pub = await platformTx((tx) => tx.ispyPublication.create({ data: { publisherId: ids.linked, brandId: reg.id, name: `Doomed Letter ${S}`, linkedBrandId: made.brandId, linkedOrganizationId: ids.org }, select: { id: true } }));
    const records = await orgBrandRecordIds(made.brandId);
    await rawPrisma().brand.delete({ where: { id: made.brandId } });
    await onOrgBrandDeleted(made.brandId, records, ids.user);
    const row = await platformTx((tx) => tx.ispyBrand.findUniqueOrThrow({ where: { id: reg.id }, select: { linkedBrandId: true } }));
    expect(row.linkedBrandId).toBeNull();
    expect((await platformTx((tx) => tx.ispyPublication.findUniqueOrThrow({ where: { id: pub.id }, select: { linkedBrandId: true } }))).linkedBrandId).toBeNull();
    expect((await syncRegistryBrandsToOrganizations(null, { publisherId: ids.linked })).created).toBe(0);
  });

  it("bulk remove skips a registry brand linked to an organization brand", async () => {
    const reg = await platformTx((tx) => tx.ispyBrand.findFirstOrThrow({ where: { publisherId: ids.linked, linkedBrandId: { not: null }, deletedAt: null }, select: { id: true } }));
    const result = await bulkRemove("brand", [reg.id], ids.user);
    expect(JSON.stringify(result)).toMatch(/unlink it first/);
    expect((await platformTx((tx) => tx.ispyBrand.findUniqueOrThrow({ where: { id: reg.id }, select: { deletedAt: true } }))).deletedAt).toBeNull();
  });

  it("a remembered unlink is not undone by the organization → registry link either", async () => {
    const { ensureIspyBrand } = await import("../ispy/structure");
    const brand = await rawPrisma().brand.create({ data: { organizationId: ids.org, name: `Kept Apart ${S}`, slug: `kept-${suffix}` } });
    const reg = await platformTx((tx) => tx.ispyBrand.create({ data: { publisherId: ids.linked, name: `Kept Apart ${S}`, linkedBrandId: brand.id }, select: { id: true } }));
    expect((await platformTx((tx) => applyRegistryBrandLink(tx, reg.id, null))).ok).toBe(true);
    const got = await platformTx((tx) => ensureIspyBrand(tx, ids.linked, brand.id));
    expect(got).not.toBe(reg.id);
    expect((await platformTx((tx) => tx.ispyBrand.findUniqueOrThrow({ where: { id: reg.id }, select: { linkedBrandId: true } }))).linkedBrandId).toBeNull();
  });

  it("linking or an unchanged name never renames the organization's brand", async () => {
    const brand = await rawPrisma().brand.create({ data: { organizationId: ids.org, name: `The Club ${S}`, slug: `club-${suffix}` } });
    const reg = await platformTx((tx) => tx.ispyBrand.create({ data: { publisherId: ids.linked, name: `Club ${S}` }, select: { id: true } }));
    expect((await platformTx((tx) => applyRegistryBrandLink(tx, reg.id, brand.id))).ok).toBe(true);
    expect(await platformTx((tx) => renameOrgBrandOf(tx, reg.id, `Club ${S}`, `Club ${S}`))).toBeNull();
    expect((await rawPrisma().brand.findUniqueOrThrow({ where: { id: brand.id } })).name).toBe(`The Club ${S}`);
  });

  it("refuses a PubCommand brand of another organization", async () => {
    const db = rawPrisma();
    const other = await db.organization.create({ data: { name: `Other House ${S}`, slug: `ob2-${suffix}`, planId: ids.plan, seatLimit: 5 } });
    const foreign = await db.brand.create({ data: { organizationId: other.id, name: `Foreign ${S}`, slug: `foreign-${suffix}` } });
    const reg = await platformTx((tx) => tx.ispyBrand.create({ data: { publisherId: ids.linked, name: `Wants Foreign ${S}` }, select: { id: true } }));
    const result = await platformTx((tx) => applyRegistryBrandLink(tx, reg.id, foreign.id));
    expect(result.ok).toBe(false);
    await db.organization.delete({ where: { id: other.id } });
  });

  it("a publisher form link keeps the type staff picked", async () => {
    const { linkOrganizationToPublisher } = await import("./link");
    const db = rawPrisma();
    const org2 = await db.organization.create({ data: { name: `Typed House ${S}`, slug: `ob3-${suffix}`, planId: ids.plan, seatLimit: 5 } });
    await db.brand.create({ data: { organizationId: org2.id, name: `Typed Brand ${S}`, slug: `typed-${suffix}` } });
    const pub = await platformTx((tx) => tx.ispyPublisher.create({ data: { name: `Typed Publishing ${S}`, type: "COMPETITOR" }, select: { id: true } }));
    const linked = await linkOrganizationToPublisher({ organizationId: org2.id, publisherId: pub.id, actorId: ids.user, keepType: true });
    expect(linked.ok).toBe(true);
    expect((await platformTx((tx) => tx.ispyPublisher.findUniqueOrThrow({ where: { id: pub.id }, select: { type: true } }))).type).toBe("COMPETITOR");
    await platformTx(async (tx) => {
      await tx.ispyBrand.deleteMany({ where: { publisherId: pub.id } });
      await tx.ispyPublisher.delete({ where: { id: pub.id } });
    });
    await db.organization.delete({ where: { id: org2.id } });
  });

  it("linking a publisher gives its older registry publications Publication Setup records (needs a code and a brand)", async () => {
    const { linkOrganizationToPublisher } = await import("./link");
    const db = rawPrisma();
    const org3 = await db.organization.create({ data: { name: `Paradigm-like ${S}`, slug: `ob4-${suffix}`, planId: ids.plan, seatLimit: 5 } });
    const pub = await platformTx(async (tx) => {
      const publisher = await tx.ispyPublisher.create({ data: { name: `Paradigm-like Press ${S}`, type: "INTERNAL", feed: "FINPUB" }, select: { id: true } });
      const brand = await tx.ispyBrand.create({ data: { publisherId: publisher.id, name: `Only Brand ${S}` }, select: { id: true } });
      // Made long ago: the nightly catch-up (14 days) would never pick these up.
      const old = new Date("2025-01-01T00:00:00Z");
      await tx.ispyPublication.create({ data: { publisherId: publisher.id, brandId: brand.id, name: `Coded Letter ${S}`, code: `Q${S.slice(0, 4)}`, createdAt: old } });
      await tx.ispyPublication.create({ data: { publisherId: publisher.id, brandId: brand.id, name: `No Code Letter ${S}`, createdAt: old } });
      return publisher;
    });
    const linked = await linkOrganizationToPublisher({ organizationId: org3.id, publisherId: pub.id, actorId: ids.user });
    expect(linked.ok).toBe(true);
    if (!linked.ok) return;
    expect(linked.setupRecords.created + linked.setupRecords.linked).toBe(1);
    expect(linked.setupRecords.skipped.map((k) => k.name)).toEqual([`No Code Letter ${S}`]);
    const records = await platformTx((tx) => tx.calendarPublication.findMany({ where: { organizationId: org3.id }, select: { name: true } }));
    expect(records.map((r) => r.name)).toEqual([`Coded Letter ${S}`]);
    await platformTx(async (tx) => {
      await tx.ispyPublication.deleteMany({ where: { publisherId: pub.id } });
      await tx.ispyBrand.deleteMany({ where: { publisherId: pub.id } });
      await tx.ispyPublisher.delete({ where: { id: pub.id } });
    });
    await db.organization.delete({ where: { id: org3.id } });
  });
});
