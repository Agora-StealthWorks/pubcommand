import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { platformTx, rawPrisma, tenantDb } from "@pubcommand/db";

// Outside a request: work scheduled for after the response is dropped (Brain notes, websites).
vi.mock("next/server", () => ({ after: () => undefined }));

const { provisionIspyPublication } = await import("./provision");
const { mergePublications, mergePublishers, planPublisherMerge } = await import("./merge");
const { ensureIspyBrand } = await import("./structure");
const { linkEditorToGuru, releaseEditorGuruLinks } = await import("./setup-sync");
const { mergeRecords } = await import("../publications/merge-records");
const { bulkRemove, undoBulkRemove } = await import("../publications/bulk");
const { editGuru } = await import("../publications/edit");
const { linkEditorRecord, unlinkEditorRecord } = await import("../pubsetup/records");
const { clearRegistryCache } = await import("../promo-model/registry-links");

/**
 * Registry ↔ tenancy repairs (docs/DATA-MODEL.md): a general-niche organization linked to a publisher gets its new
 * Publication Setup records provisioned; Manage's and the agent's pairwise merges refuse what the merge popup refuses;
 * brand folds give the publications the keeper's PubCommand brand and organization; a brand moved to another
 * publisher leaves no cross-publisher brand behind; an editor's automatic guru links follow unlink, role changes and
 * archiving (never a staff link); a guru rename renames its editors and a guru removal unlinks them (Undo relinks);
 * a publisher linked to a purged organization can be removed. Creates everything it needs (no seed data).
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";
delete process.env.MACHINEMAIL_API_KEY;

const suffix = randomBytes(4).toString("hex");
const S = suffix.toUpperCase();
const C = S.slice(0, 5);
const ids: Record<string, string> = {};
const rel = (guruId: string) => platformTx((tx) => tx.ispyGuruPublication.findMany({ where: { guruId }, select: { publicationId: true, role: true, source: true } }));

describe("registry sync repairs", () => {
  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    const db = rawPrisma();
    const plan = await db.plan.create({ data: { key: `rr-${suffix}`, name: "Repairs test", seatLimit: 5, monthlyPriceCents: 0 } });
    const user = await db.user.create({ data: { email: `rr-${suffix}@example.com`, name: "Repairs staff" } });
    const org = await db.organization.create({ data: { name: `Repair House ${S}`, slug: `rr-${suffix}`, planId: plan.id, seatLimit: 5 } });
    const org2 = await db.organization.create({ data: { name: `Repair Two ${S}`, slug: `rr2-${suffix}`, planId: plan.id, seatLimit: 5 } });
    const brand = await db.brand.create({ data: { organizationId: org.id, name: `Repair Brand ${S}`, slug: `rr-${suffix}`, niche: "general" } });
    const brand2 = await db.brand.create({ data: { organizationId: org2.id, name: `Repair Brand Two ${S}`, slug: `rr2-${suffix}`, niche: "general" } });
    Object.assign(ids, { plan: plan.id, user: user.id, org: org.id, org2: org2.id, brand: brand.id, brand2: brand2.id });
    const t = tenantDb(org.id);
    const cal = async (letter: string) => (await t.calendarPublication.create({ data: { organizationId: org.id, brandId: brand.id, code: `${letter}${C}`, name: `Letter ${letter} ${S}`, slug: `rr-${letter.toLowerCase()}-${suffix}` } })).id;
    ids.cal1 = await cal("A");
    ids.cal2 = await cal("B");
    ids.cal3 = await cal("D");
    ids.cal2b = (await tenantDb(org2.id).calendarPublication.create({ data: { organizationId: org2.id, brandId: brand2.id, code: `E${C}`, name: `Other Letter ${S}`, slug: `rr-e-${suffix}` } })).id;
    await platformTx(async (tx) => {
      ids.publisher = (await tx.ispyPublisher.create({ data: { name: `Repair Publishing ${S}`, type: "INTERNAL", linkedOrganizationId: org.id } })).id;
      ids.publisher2 = (await tx.ispyPublisher.create({ data: { name: `Repair Two Publishing ${S}`, type: "INTERNAL", linkedOrganizationId: org2.id } })).id;
      const link = { publisherId: ids.publisher, linkedOrganizationId: org.id, linkedBrandId: brand.id };
      ids.r1 = (await tx.ispyPublication.create({ data: { ...link, name: `Letter A ${S}`, code: `A${C}`, linkedCalendarPublicationId: ids.cal1 } })).id;
      ids.r2 = (await tx.ispyPublication.create({ data: { ...link, name: `Letter B ${S}`, code: `B${C}`, linkedCalendarPublicationId: ids.cal2 } })).id;
      ids.r3 = (await tx.ispyPublication.create({ data: { ...link, name: `Letter D ${S}`, code: `D${C}`, linkedCalendarPublicationId: ids.cal3 } })).id;
      ids.rOther = (await tx.ispyPublication.create({ data: { publisherId: ids.publisher2, linkedOrganizationId: org2.id, name: `Other Letter ${S}`, code: `E${C}`, linkedCalendarPublicationId: ids.cal2b } })).id;
      ids.guru = (await tx.ispyGuru.create({ data: { name: `Rita Repair ${S}`, publisherId: ids.publisher } })).id;
      // A staff link on D: never touched by Publication Setup.
      await tx.ispyGuruPublication.create({ data: { guruId: ids.guru, publicationId: ids.r3, role: "editor", source: "staff" } });
      // The guru's mail names it on B (a list of B).
      ids.listB = (await tx.ispyList.create({ data: { publisherId: ids.publisher, publicationId: ids.r2, name: `Letter B Daily ${S}` } })).id;
      await tx.ispyGuruList.create({ data: { guruId: ids.guru, listId: ids.listB } });
    });
    ids.editor = (await t.pubEditor.create({ data: { organizationId: org.id, brandId: brand.id, name: `Rita Repair ${S}`, slug: `rita-${suffix}` } })).id;
    for (const c of [ids.cal1!, ids.cal2!, ids.cal3!]) await t.pubPublicationEditor.create({ data: { organizationId: org.id, publicationId: c, editorId: ids.editor, role: "lead" } });
    clearRegistryCache();
  });

  afterAll(async () => {
    await platformTx(async (tx) => {
      await tx.ispyGuru.deleteMany({ where: { name: { contains: S } } });
      await tx.ispyPublisher.deleteMany({ where: { name: { contains: S } } });
    });
    await rawPrisma().organization.deleteMany({ where: { id: { in: [ids.org!, ids.org2!, ids.org3].filter(Boolean) as string[] } } });
    await rawPrisma().plan.deleteMany({ where: { id: ids.plan } });
    await rawPrisma().user.deleteMany({ where: { id: ids.user } });
    clearRegistryCache();
  });

  it("a general-niche organization linked to a publisher gets new Setup records into the registry; an unlinked one does not", async () => {
    const t = tenantDb(ids.org!);
    const rec = await t.calendarPublication.create({ data: { organizationId: ids.org!, brandId: ids.brand!, code: `N${C}`, name: `New Letter ${S}`, slug: `rr-n-${suffix}` } });
    await provisionIspyPublication({ organizationId: ids.org!, brandId: ids.brand!, calendarPublicationId: rec.id, name: rec.name, actorId: null });
    const made = await platformTx((tx) => tx.ispyPublication.findFirst({ where: { linkedCalendarPublicationId: rec.id, deletedAt: null }, select: { publisherId: true } }));
    expect(made?.publisherId).toBe(ids.publisher);

    const db = rawPrisma();
    const org3 = await db.organization.create({ data: { name: `Lonely ${S}`, slug: `rr3-${suffix}`, planId: ids.plan!, seatLimit: 5 } });
    ids.org3 = org3.id;
    const brand3 = await db.brand.create({ data: { organizationId: org3.id, name: `Lonely ${S}`, slug: `rr3-${suffix}`, niche: "general" } });
    const rec3 = await tenantDb(org3.id).calendarPublication.create({ data: { organizationId: org3.id, brandId: brand3.id, code: `L${C}`, name: `Lonely Letter ${S}`, slug: `rr-l-${suffix}` } });
    await provisionIspyPublication({ organizationId: org3.id, brandId: brand3.id, calendarPublicationId: rec3.id, name: rec3.name, actorId: null });
    expect(await platformTx((tx) => tx.ispyPublication.count({ where: { linkedCalendarPublicationId: rec3.id } }))).toBe(0);
  });

  it("Manage's and the agent's pairwise merges refuse what the merge popup refuses", async () => {
    // Two publications linked to different Publication Setup records.
    expect(await mergePublications(ids.r2!, ids.r1!, ids.user!)).toEqual({ error: expect.stringMatching(/different Publication Setup records/) });
    // Publishers of different organizations: the dry run and the merge both refuse.
    expect(await planPublisherMerge(ids.publisher2!, ids.publisher!)).toEqual({ error: expect.stringMatching(/different organizations/) });
    expect(await mergePublishers(ids.publisher2!, ids.publisher!, ids.user!)).toEqual({ error: expect.stringMatching(/different organizations/) });
    const live = await platformTx((tx) => tx.ispyPublication.count({ where: { id: { in: [ids.r1!, ids.r2!] }, deletedAt: null } }));
    expect(live).toBe(2);
    expect(await platformTx((tx) => tx.ispyPublisher.count({ where: { id: ids.publisher2!, deletedAt: null } }))).toBe(1);
  });

  it("brand folds give the publications the keeper's PubCommand brand and organization", async () => {
    // mergeBrandInto: an unlinked duplicate brand's publication.
    // One brand record: the keeper is the registry side of its own organization brand (same id).
    const foldPc = await rawPrisma().brand.create({ data: { organizationId: ids.org!, name: `Fold Keep ${S}`, slug: `rr-fk-${suffix}`, niche: "general" } });
    const [keep, dup, pub] = await platformTx(async (tx) => {
      const k = (await tx.ispyBrand.create({ data: { id: foldPc.id, publisherId: ids.publisher!, name: `Fold Keep ${S}`, linkedBrandId: foldPc.id } })).id;
      const d = (await tx.ispyBrand.create({ data: { publisherId: ids.publisher!, name: `Fold Dup ${S}` } })).id;
      const p = (await tx.ispyPublication.create({ data: { publisherId: ids.publisher!, brandId: d, name: `Fold Letter ${S}` } })).id;
      return [k, d, p];
    });
    const done = await mergeRecords("brand", [dup, keep], keep, ids.user!);
    expect(done.ok).toBe(true);
    expect(await platformTx((tx) => tx.ispyPublication.findUnique({ where: { id: pub }, select: { brandId: true, linkedBrandId: true, linkedOrganizationId: true } }))).toEqual({
      brandId: keep,
      linkedBrandId: foldPc.id,
      linkedOrganizationId: ids.org,
    });

    // mergePublisherInto: the duplicate publisher's same-name brand folds into the keeper's linked brand.
    const [dupPublisher, twinPub] = await platformTx(async (tx) => {
      const p = (await tx.ispyPublisher.create({ data: { name: `Twin Publishing ${S}`, type: "COMPETITOR" } })).id;
      const b = (await tx.ispyBrand.create({ data: { publisherId: p, name: `Fold Keep ${S}` } })).id;
      const x = (await tx.ispyPublication.create({ data: { publisherId: p, brandId: b, name: `Twin Letter ${S}` } })).id;
      return [p, x];
    });
    const merged = await mergePublishers(dupPublisher, ids.publisher!, ids.user!);
    expect("ok" in merged && merged.ok).toBe(true);
    expect(await platformTx((tx) => tx.ispyPublication.findUnique({ where: { id: twinPub }, select: { publisherId: true, brandId: true, linkedBrandId: true, linkedOrganizationId: true } }))).toEqual({
      publisherId: ids.publisher,
      brandId: keep,
      linkedBrandId: foldPc.id,
      linkedOrganizationId: ids.org,
    });
  });

  it("a registry brand moved to another publisher leaves no publication with another publisher's brand", async () => {
    const db = rawPrisma();
    const pcBrand = await db.brand.create({ data: { organizationId: ids.org2!, name: `Mover ${S}`, slug: `rr-mv-${suffix}`, niche: "general" } });
    const [oldPublisher, newPublisher, moved, left] = await platformTx(async (tx) => {
      const a = (await tx.ispyPublisher.create({ data: { name: `Old Home ${S}`, type: "COMPETITOR" } })).id;
      const b = (await tx.ispyPublisher.create({ data: { name: `New Home ${S}`, type: "COMPETITOR" } })).id;
      const brand = (await tx.ispyBrand.create({ data: { publisherId: a, name: `Mover ${S}`, linkedBrandId: pcBrand.id } })).id;
      const l = (await tx.ispyPublication.create({ data: { publisherId: a, brandId: brand, name: `Left Behind ${S}` } })).id;
      return [a, b, brand, l];
    });
    const brandId = await platformTx((tx) => ensureIspyBrand(tx, newPublisher, pcBrand.id));
    // One brand record: the moved registry brand now has its organization brand's id.
    expect(brandId).toBe(pcBrand.id);
    expect(await platformTx((tx) => tx.ispyBrand.findUnique({ where: { id: moved }, select: { id: true } }))).toBeNull();
    expect(await platformTx((tx) => tx.ispyBrand.findUnique({ where: { id: pcBrand.id }, select: { publisherId: true } }))).toEqual({ publisherId: newPublisher });
    expect(await platformTx((tx) => tx.ispyPublication.findUnique({ where: { id: left }, select: { publisherId: true, brandId: true } }))).toEqual({ publisherId: oldPublisher, brandId: null });
  });

  it("an editor's automatic guru links follow unlink, role changes and archiving; staff links are never touched", async () => {
    await linkEditorToGuru(ids.editor!, null);
    const byPub = async () => new Map((await rel(ids.guru!)).map((r) => [r.publicationId, `${r.role}/${r.source}`]));
    let links = await byPub();
    expect(links.get(ids.r1!)).toBe("editor/auto");
    expect(links.get(ids.r2!)).toBe("editor/auto");
    expect(links.get(ids.r3!)).toBe("editor/staff");

    const scope = { organizationId: ids.org!, brandId: ids.brand!, actorId: ids.user! };
    // Unlinked from A: the automatic link goes.
    expect(await unlinkEditorRecord(scope, ids.cal1!, ids.editor!)).toBe(true);
    // Lead → contributor on B: the automatic link steps down.
    expect((await linkEditorRecord(scope, ids.cal2!, ids.editor!, "contributor")).ok).toBe(true);
    links = await byPub();
    expect(links.has(ids.r1!)).toBe(false);
    expect(links.get(ids.r2!)).toBe("contributor/auto");
    expect(links.get(ids.r3!)).toBe("editor/staff");
    const audit = await platformTx((tx) => tx.platformAuditLog.findMany({ where: { action: "ispy.guru.publications_released", targetId: ids.guru! }, select: { metadata: true } }));
    expect(audit.length).toBe(2);

    // Back to lead: it steps up again.
    await linkEditorRecord(scope, ids.cal2!, ids.editor!, "lead");
    expect((await byPub()).get(ids.r2!)).toBe("editor/auto");

    // Archived: B keeps a contributor link (the guru's mail is on B's list), D's staff link stays.
    await tenantDb(ids.org!).pubEditor.updateMany({ where: { id: ids.editor! }, data: { deletedAt: new Date() } });
    const release = await releaseEditorGuruLinks(ids.editor!, [ids.cal1!, ids.cal2!, ids.cal3!], ids.user!);
    expect(release?.downgraded).toEqual([ids.r2]);
    links = await byPub();
    expect(links.get(ids.r2!)).toBe("contributor/auto");
    expect(links.get(ids.r3!)).toBe("editor/staff");

    // Restored: the links come back as Publication Setup says.
    await tenantDb(ids.org!).pubEditor.updateMany({ where: { id: ids.editor! }, data: { deletedAt: null } });
    await releaseEditorGuruLinks(ids.editor!, [ids.cal2!, ids.cal3!], ids.user!);
    expect((await byPub()).get(ids.r2!)).toBe("editor/auto");
  });

  it("a guru rename renames its Publication Setup editors; removing the guru unlinks them and Undo links them again", async () => {
    const renamed = await editGuru(ids.user!, ids.guru!, { name: `Rita Renamed ${S}`, aliases: "" });
    expect(renamed.ok).toBe(true);
    expect(await tenantDb(ids.org!).pubEditor.findFirst({ where: { id: ids.editor! }, select: { name: true, ispyGuruId: true } })).toEqual({ name: `Rita Renamed ${S}`, ispyGuruId: ids.guru });
    expect(await rawPrisma().auditLog.count({ where: { organizationId: ids.org!, action: "pubsetup.editor.renamed", targetId: ids.editor! } })).toBe(1);

    const removed = await bulkRemove("guru", [ids.guru!], ids.user!);
    expect(removed.removed.map((r) => r.id)).toEqual([ids.guru]);
    expect((await tenantDb(ids.org!).pubEditor.findFirst({ where: { id: ids.editor! }, select: { ispyGuruId: true } }))?.ispyGuruId).toBeNull();
    expect(await rawPrisma().auditLog.count({ where: { organizationId: ids.org!, action: "pubsetup.editor.guru_unlinked", targetId: ids.editor! } })).toBe(1);

    const undone = await undoBulkRemove(removed.batch, ids.user!);
    expect(undone).toMatchObject({ ok: true, restored: 1 });
    expect((await tenantDb(ids.org!).pubEditor.findFirst({ where: { id: ids.editor! }, select: { ispyGuruId: true } }))?.ispyGuruId).toBe(ids.guru);
  });

  it("a publisher linked to an organization that no longer exists can be removed", async () => {
    const ghost = await platformTx(async (tx) => (await tx.ispyPublisher.create({ data: { name: `Ghost Publishing ${S}`, type: "INTERNAL", linkedOrganizationId: "00000000-0000-4000-8000-000000000001" } })).id);
    const live = await bulkRemove("publisher", [ids.publisher2!], ids.user!);
    expect(live.skipped[0]?.reason).toMatch(/linked to a PubCommand organization/);
    const done = await bulkRemove("publisher", [ghost], ids.user!);
    expect(done.removed.map((r) => r.id)).toEqual([ghost]);
    expect(await platformTx((tx) => tx.ispyPublisher.findUnique({ where: { id: ghost }, select: { linkedOrganizationId: true } }))).toEqual({ linkedOrganizationId: null });
  });
});
