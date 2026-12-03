import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { platformTx, rawPrisma, tenantDb } from "@pubcommand/db";
import { clearRegistryCache } from "../promo-model/registry-links";
import { ensureSetupRecord, linkEditorToGuru, pushRegistryToSetup, pushSetupToRegistry, reconcilePublicationSetup } from "./setup-sync";
import { setSetupRecordType, setupRecordType } from "../publication-types/setup-type";

/**
 * Publication Setup ↔ the Publications registry against the local database: a registry save updates the linked
 * record's name and code (and re-points its issues), a Publication Setup save updates the registry (keeping the old
 * name as an alias) only when the organization owns the publication, clashing codes are left alone with a typed
 * warning, staff can clear a registry code, long registry names are cut for Publication Setup without a ping-pong,
 * archived records are skipped, the reconcile job only fills what is missing (and repairs a record saved after its
 * registry publication) and is idempotent, and editors link to the registry guru they name only when it is on the
 * organization's publications or publishers. Creates everything it needs (no seed data).
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const suffix = randomBytes(4).toString("hex");
const S = suffix.toUpperCase();
const ids = {
  org: "", plan: "", brand: "", publisher: "", other: "",
  calA: "", calB: "", calC: "", calD: "", calE: "",
  pubA: "", pubB: "", pubC: "", pubD: "", pubE: "", pubX: "",
  guru: "", namesake: "", loner: "", editor: "", stranger: "", solo: "", issue: "", mapping: "", calPromo: "",
  // A second organization with two brands, and its publisher (setup_no_brand, org mismatch).
  org2: "", publisher2: "",
};
const code = (letter: string) => `${letter}${S.slice(0, 6)}`;
const kinds = (r: { warnings: { kind: string }[] }) => r.warnings.map((w) => w.kind);

describe("publication setup ↔ registry sync", () => {
  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    const db = rawPrisma();
    const plan = await db.plan.create({ data: { key: `ss-${suffix}`, name: "Setup sync test", seatLimit: 5, monthlyPriceCents: 0 } });
    const org = await db.organization.create({ data: { name: `SS ${suffix}`, slug: `ss-${suffix}`, planId: plan.id, seatLimit: 5 } });
    const brand = await db.brand.create({ data: { organizationId: org.id, name: "Sync Trader", slug: `ss-${suffix}`, niche: "finance" } });
    Object.assign(ids, { org: org.id, plan: plan.id, brand: brand.id });
    const t = tenantDb(org.id);
    const cal = (c: string, name: string, extra: Record<string, unknown> = {}) => t.calendarPublication.create({ data: { organizationId: org.id, brandId: brand.id, code: c, name, slug: c.toLowerCase(), ...extra } });
    ids.calA = (await cal(code("A"), `Alpha Letter ${S}`)).id;
    ids.calB = (await cal(code("B"), `Beta Letter ${S}`)).id;
    ids.calC = (await cal(code("C"), `Gamma Calendar Name ${S}`)).id;
    ids.calD = (await cal(code("D"), `Delta Letter ${S}`)).id;
    ids.calE = (await cal(code("E"), `Epsilon Archived ${S}`, { deletedAt: new Date() })).id;
    ids.issue = (await t.calendarIssue.create({ data: { organizationId: org.id, brandId: brand.id, publicationCode: code("A"), title: "Issue one" } })).id;
    ids.mapping = (await t.calendarListMapping.create({ data: { organizationId: org.id, brandId: brand.id, labelKey: `alpha list ${suffix}`, label: `Alpha List ${S}`, pubCode: code("A") } })).id;
    ids.calPromo = (await t.calendarPromo.create({ data: { organizationId: org.id, brandId: brand.id, name: `Alpha Promo ${S}`, product: code("A") } })).id;
    await platformTx(async (tx) => {
      ids.publisher = (await tx.ispyPublisher.create({ data: { name: `Sync House ${S}`, type: "INTERNAL", linkedOrganizationId: org.id } })).id;
      ids.other = (await tx.ispyPublisher.create({ data: { name: `Rival House ${S}`, type: "COMPETITOR" } })).id;
      const link = { publisherId: ids.publisher, linkedOrganizationId: org.id, linkedBrandId: brand.id };
      ids.pubA = (await tx.ispyPublication.create({ data: { ...link, name: `Alpha Letter ${S}`, code: code("A"), funnel: "front_end", linkedCalendarPublicationId: ids.calA } })).id;
      ids.pubB = (await tx.ispyPublication.create({ data: { ...link, name: `Beta Letter ${S}`, code: code("B"), linkedCalendarPublicationId: ids.calB } })).id;
      // A registry publication with no code and a different name (the reconcile case).
      ids.pubC = (await tx.ispyPublication.create({ data: { ...link, name: `Gamma Registry Name ${S}`, linkedCalendarPublicationId: ids.calC } })).id;
      // Linked to a record of this organization, but under another organization's publisher.
      ids.pubD = (await tx.ispyPublication.create({ data: { publisherId: ids.other, name: `Delta Letter ${S}`, code: code("D"), linkedCalendarPublicationId: ids.calD } })).id;
      // Linked to an archived record.
      ids.pubE = (await tx.ispyPublication.create({ data: { ...link, name: `Epsilon Registry ${S}`, linkedCalendarPublicationId: ids.calE } })).id;
      // An unlinked publication of the same publisher holding code X (registry clash).
      ids.pubX = (await tx.ispyPublication.create({ data: { publisherId: ids.publisher, name: `Unlinked ${S}`, code: code("X") } })).id;
      ids.guru = (await tx.ispyGuru.create({ data: { name: `Jane Sync ${S}`, publisherId: ids.publisher } })).id;
      ids.namesake = (await tx.ispyGuru.create({ data: { name: `Bob Rival ${S}`, publisherId: ids.other } })).id;
      ids.loner = (await tx.ispyGuru.create({ data: { name: `Solo Name ${S}` } })).id;
    });
    const editor = (name: string, slug: string) => t.pubEditor.create({ data: { organizationId: org.id, brandId: brand.id, name, slug } });
    ids.editor = (await editor(`jane sync ${S}`, `jane-${suffix}`)).id;
    ids.stranger = (await editor(`Bob Rival ${S}`, `bob-${suffix}`)).id;
    ids.solo = (await editor(`Solo Name ${S}`, `solo-${suffix}`)).id;
    await t.pubPublicationEditor.create({ data: { organizationId: org.id, publicationId: ids.calA, editorId: ids.editor, role: "co-editor" } });
    clearRegistryCache();
  });

  afterAll(async () => {
    await rawPrisma().organization.deleteMany({ where: { id: { in: [ids.org, ids.org2].filter(Boolean) } } });
    await rawPrisma().plan.deleteMany({ where: { id: ids.plan } });
    await platformTx(async (tx) => {
      await tx.ispyGuru.deleteMany({ where: { id: { in: [ids.guru, ids.namesake, ids.loner] } } });
      await tx.ispyPublisher.deleteMany({ where: { id: { in: [ids.publisher, ids.other, ids.publisher2].filter(Boolean) } } });
    });
    clearRegistryCache();
  });

  const calendar = async (id: string) => (await tenantDb(ids.org).calendarPublication.findFirst({ where: { id }, select: { name: true, code: true, tier: true, pubType: true } }))!;
  const registry = (id: string) => platformTx((tx) => tx.ispyPublication.findUniqueOrThrow({ where: { id }, select: { name: true, code: true, aliases: true } }));
  const setRegistry = (id: string, data: { name?: string; code?: string | null }) => platformTx((tx) => tx.ispyPublication.update({ where: { id }, data }));
  const setCalendar = (id: string, data: { name?: string; code?: string }) => tenantDb(ids.org).calendarPublication.updateMany({ where: { id }, data });

  it("a registry save updates the record's name and code and re-points its issues; the type is never copied into Tier", async () => {
    await setRegistry(ids.pubA, { name: `Alpha Renamed ${S}`, code: code("N") });
    const r = await pushRegistryToSetup(ids.pubA, null);
    expect(r.warnings).toEqual([]);
    expect(await calendar(ids.calA)).toMatchObject({ name: `Alpha Renamed ${S}`, code: code("N"), tier: null, pubType: null });
    const issue = await tenantDb(ids.org).calendarIssue.findFirst({ where: { id: ids.issue }, select: { publicationCode: true } });
    expect(issue?.publicationCode).toBe(code("N"));
    // List mappings and calendar promos point at the publication by code too: they move with it.
    expect(r.pair).toMatchObject({ issuesRepointed: 1, listMappingsRepointed: 1, calendarPromosRepointed: 1 });
    expect((await tenantDb(ids.org).calendarListMapping.findFirst({ where: { id: ids.mapping }, select: { pubCode: true } }))?.pubCode).toBe(code("N"));
    expect((await tenantDb(ids.org).calendarPromo.findFirst({ where: { id: ids.calPromo }, select: { product: true } }))?.product).toBe(code("N"));
    const audit = await tenantDb(ids.org).auditLog.findFirst({ where: { action: "pubsetup.publication.registry_synced", targetId: ids.calA }, select: { targetType: true } });
    expect(audit?.targetType).toBe("calendar_publication");
  });

  it("a registry code another record of the brand uses is left alone, with a typed warning", async () => {
    await setRegistry(ids.pubA, { code: code("C") });
    const r = await pushRegistryToSetup(ids.pubA, null);
    expect(kinds(r)).toEqual(["calendar_code_clash"]);
    expect((await calendar(ids.calA)).code).toBe(code("N"));
    await setRegistry(ids.pubA, { code: code("N") });
  });

  it("staff can clear a registry code: a registry save does not write the record's code back", async () => {
    await setRegistry(ids.pubA, { code: null });
    await pushRegistryToSetup(ids.pubA, null);
    expect((await registry(ids.pubA)).code).toBeNull();
    expect((await calendar(ids.calA)).code).toBe(code("N"));
    await setRegistry(ids.pubA, { code: code("N") });
  });

  it("a registry name longer than Publication Setup allows is cut there and never pushed back", async () => {
    const long = `Beta ${"Long ".repeat(30)}${S}`;
    await setRegistry(ids.pubB, { name: long });
    await pushRegistryToSetup(ids.pubB, null);
    expect((await calendar(ids.calB)).name).toBe(long.slice(0, 120).trim());
    const back = await pushSetupToRegistry(ids.calB, null);
    expect(back.pair?.registry).toEqual({});
    expect((await registry(ids.pubB)).name).toBe(long);
  });

  it("a Publication Setup save updates the registry and keeps the old name as an alias", async () => {
    await setCalendar(ids.calA, { name: `Alpha Setup ${S}`, code: code("S") });
    const r = await pushSetupToRegistry(ids.calA, null);
    expect(r.warnings).toEqual([]);
    const pub = await registry(ids.pubA);
    expect(pub).toMatchObject({ name: `Alpha Setup ${S}`, code: code("S") });
    expect(pub.aliases).toContain(`Alpha Renamed ${S}`);
  });

  it("a Publication Setup code another registry publication of the publisher has is left alone there", async () => {
    await setCalendar(ids.calA, { code: code("X") });
    const r = await pushSetupToRegistry(ids.calA, null);
    expect(kinds(r)).toEqual(["registry_code_clash"]);
    expect((await registry(ids.pubA)).code).toBe(code("S"));
    await setCalendar(ids.calA, { code: code("S") });
  });

  it("Publication Setup never writes to a registry publication another organization's publisher owns", async () => {
    await setCalendar(ids.calD, { name: `Delta Changed ${S}`, code: code("Q") });
    const r = await pushSetupToRegistry(ids.calD, null);
    expect(kinds(r)).toContain("not_owner");
    expect(await registry(ids.pubD)).toMatchObject({ name: `Delta Letter ${S}`, code: code("D") });
  });

  it("archived records are left alone", async () => {
    expect((await pushRegistryToSetup(ids.pubE, null)).pair).toBeNull();
    expect((await registry(ids.pubE)).code).toBeNull();
  });

  it("Pub type: a Publication Setup save writes the Publications record's type, only for the organization's own publisher", async () => {
    const funnel = (id: string) => platformTx((tx) => tx.ispyPublication.findUniqueOrThrow({ where: { id }, select: { funnel: true } })).then((r) => r.funnel);
    const scope = { organizationId: ids.org, actorId: null };
    expect(await setupRecordType(ids.calA, ids.org)).toEqual({ key: "front_end", editable: true });
    expect(await setSetupRecordType(ids.calA, "Back-end", scope)).toEqual({ ok: true, changed: true });
    expect(await funnel(ids.pubA)).toBe("back_end");
    expect(await setSetupRecordType(ids.calA, "back_end", scope)).toEqual({ ok: true, changed: false });
    expect(await setSetupRecordType(ids.calA, "Mid-tier", scope)).toMatchObject({ ok: false, error: expect.stringContaining("is not a publication type") });
    // Choosing a type clears the old Tier, so "Not set" sticks.
    await tenantDb(ids.org).calendarPublication.updateMany({ where: { id: ids.calA }, data: { tier: "Back-end" } });
    expect(await setSetupRecordType(ids.calA, "", scope)).toEqual({ ok: true, changed: true });
    expect((await calendar(ids.calA)).tier).toBeNull();
    expect(await funnel(ids.pubA)).toBeNull();
    expect((await pushSetupToRegistry(ids.calA, null, "fill")).pair?.registry.funnel).toBeUndefined();
    expect(await setSetupRecordType(ids.calA, "front_end", scope)).toEqual({ ok: true, changed: true });
    // Another organization's publisher: shown, not editable, never changed.
    expect(await setupRecordType(ids.calD, ids.org)).toEqual({ key: null, editable: false });
    expect(await setSetupRecordType(ids.calD, "Back-end", scope)).toMatchObject({ ok: false, error: expect.stringContaining("another organization") });
    expect(await funnel(ids.pubD)).toBeNull();
    // Not in Publications: nothing to show, and a type cannot be set.
    const lone = await tenantDb(ids.org).calendarPublication.create({ data: { organizationId: ids.org, brandId: ids.brand, code: code("Z"), name: `Lone ${S}`, slug: code("Z").toLowerCase() } });
    expect(await setupRecordType(lone.id, ids.org)).toBeNull();
    expect(await setSetupRecordType(lone.id, "", scope)).toEqual({ ok: true, changed: false });
    expect(await setSetupRecordType(lone.id, "Back-end", scope)).toMatchObject({ ok: false });
    // The shared reader shows the registry type, never the old Tier.
    const { getPublication } = await import("../pubsetup/read");
    expect(await getPublication(ids.org, ids.brand, ids.calA)).toMatchObject({ publicationType: "front_end", typeLabel: "Front-end" });
  });

  it("an old Tier gives a registry publication with no type its type, once, then is cleared, and never overwrites one", async () => {
    const funnel = (id: string) => platformTx((tx) => tx.ispyPublication.findUniqueOrThrow({ where: { id }, select: { funnel: true } })).then((r) => r.funnel);
    await tenantDb(ids.org).calendarPublication.updateMany({ where: { id: ids.calB }, data: { tier: "Back-end" } });
    const r = await pushSetupToRegistry(ids.calB, null, "fill");
    expect(r.pair?.registry.funnel).toEqual([null, "back_end"]);
    expect(await funnel(ids.pubB)).toBe("back_end");
    // Used once: the Tier is cleared, so a type cleared later is never brought back from it.
    expect((await calendar(ids.calB)).tier).toBeNull();
    await tenantDb(ids.org).calendarPublication.updateMany({ where: { id: ids.calB }, data: { tier: "Front-end" } });
    expect((await pushSetupToRegistry(ids.calB, null, "fill")).pair?.registry.funnel).toBeUndefined();
    expect(await funnel(ids.pubB)).toBe("back_end");
    await platformTx((tx) => tx.ispyPublication.update({ where: { id: ids.pubB }, data: { funnel: null } }));
    await tenantDb(ids.org).calendarPublication.updateMany({ where: { id: ids.calB }, data: { tier: null } });
  });

  it("a new publication of the organization's publisher gets its Publication Setup record (wiki, VidRipper)", async () => {
    const made = await platformTx(async (tx) => ({
      withCode: (await tx.ispyPublication.create({ data: { publisherId: ids.publisher, name: `Microcap ${S}`, code: code("M"), funnel: "back_end" } })).id,
      noCode: (await tx.ispyPublication.create({ data: { publisherId: ids.publisher, name: `Codeless ${S}` } })).id,
    }));
    const r = await pushRegistryToSetup(made.withCode, null);
    expect(r.setupRecord).toMatchObject({ action: "created", organizationId: ids.org, brandId: ids.brand });
    const pub = await platformTx((tx) => tx.ispyPublication.findUniqueOrThrow({ where: { id: made.withCode }, select: { linkedCalendarPublicationId: true, linkedOrganizationId: true, linkedBrandId: true } }));
    expect(pub).toMatchObject({ linkedOrganizationId: ids.org, linkedBrandId: ids.brand });
    const record = await tenantDb(ids.org).calendarPublication.findFirst({ where: { id: pub.linkedCalendarPublicationId! }, select: { name: true, code: true, tier: true, active: true } });
    expect(record).toEqual({ name: `Microcap ${S}`, code: code("M"), tier: null, active: true });
    // The organization's wiki and VidRipper's publication list read Publication Setup: it is there now.
    const { getPublications } = await import("../pubsetup/read");
    expect((await getPublications(ids.org, ids.brand)).map((p) => p.code)).toContain(code("M"));
    const { publisherPicker } = await import("../intel/video-publisher");
    const picker = await publisherPicker({ organizationId: ids.org, orgSlug: `ss-${suffix}` });
    expect(picker.publications.filter((p) => p.brandId === ids.brand).map((p) => p.code)).toContain(code("M"));
    const audit = await tenantDb(ids.org).auditLog.findFirst({ where: { action: "pubsetup.publication.created", targetId: pub.linkedCalendarPublicationId! }, select: { targetType: true } });
    expect(audit?.targetType).toBe("calendar_publication");
    // Saving again changes nothing (it is linked now).
    expect((await pushRegistryToSetup(made.withCode, null)).setupRecord).toEqual({ action: "none" });
    // Publication Setup needs a code: none is a typed warning and no record.
    const none = await pushRegistryToSetup(made.noCode, null);
    expect(kinds(none)).toEqual(["setup_no_code"]);
    expect((await platformTx((tx) => tx.ispyPublication.findUniqueOrThrow({ where: { id: made.noCode }, select: { linkedCalendarPublicationId: true } }))).linkedCalendarPublicationId).toBeNull();
    // A live record with the same name is linked, never duplicated.
    const twin = await tenantDb(ids.org).calendarPublication.create({ data: { organizationId: ids.org, brandId: ids.brand, code: code("L"), name: `Twin Letter ${S}`, slug: `twin-${suffix}` } });
    const twinPub = await platformTx(async (tx) => (await tx.ispyPublication.create({ data: { publisherId: ids.publisher, name: `twin letter ${S}` } })).id);
    expect((await pushRegistryToSetup(twinPub, null)).setupRecord).toMatchObject({ action: "linked", calendarPublicationId: twin.id });
    expect(await tenantDb(ids.org).calendarPublication.count({ where: { brandId: ids.brand, name: { contains: "Twin", mode: "insensitive" } } })).toBe(1);
  });

  it("editors link to the registry guru on their publications or publishers only", async () => {
    clearRegistryCache();
    const r = await linkEditorToGuru(ids.editor, null);
    expect(r).toMatchObject({ guruId: ids.guru, linked: true, guruPublicationsAdded: 1 });
    const links = await platformTx((tx) => tx.ispyGuruPublication.findMany({ where: { guruId: ids.guru }, select: { publicationId: true, role: true } }));
    // Publication Setup's co-editor is an editor in the registry.
    expect(links).toEqual([{ publicationId: ids.pubA, role: "editor" }]);
    const audit = await platformTx((tx) => tx.platformAuditLog.findFirst({ where: { action: "ispy.guru.publications_linked", targetId: ids.guru }, select: { targetType: true } }));
    expect(audit?.targetType).toBe("ispy_guru");
    // A namesake at another publisher, and a guru with no publisher, are not linked by name alone.
    expect(await linkEditorToGuru(ids.stranger, null)).toMatchObject({ guruId: null, linked: false });
    expect(await linkEditorToGuru(ids.solo, null)).toMatchObject({ guruId: null, linked: false });
    // Again: nothing new.
    expect(await linkEditorToGuru(ids.editor, null)).toMatchObject({ linked: false, guruPublicationsAdded: 0 });
  });

  it("the reconcile job fills only what is missing, lists name differences and is idempotent", async () => {
    const first = await reconcilePublicationSetup();
    expect((await registry(ids.pubC)).code).toBe(code("C"));
    // Names that differ (registry saved last) are never overwritten, in either direction.
    expect((await registry(ids.pubC)).name).toBe(`Gamma Registry Name ${S}`);
    expect((await calendar(ids.calC)).name).toBe(`Gamma Calendar Name ${S}`);
    expect(first.names).toContainEqual({ calendarPublicationId: ids.calC, calendarName: `Gamma Calendar Name ${S}`, registryName: `Gamma Registry Name ${S}` });
    // Not owned: listed, never written.
    expect(first.names.map((n) => n.calendarPublicationId)).toContain(ids.calD);
    expect((await registry(ids.pubD)).name).toBe(`Delta Letter ${S}`);
    const second = await reconcilePublicationSetup();
    expect(second).toMatchObject({ registryCodesFilled: 0, typesFilled: 0, repaired: 0, issuesRepointed: 0, editorsLinked: 0, guruPublicationsAdded: 0 });
    expect(second.names).toContainEqual({ calendarPublicationId: ids.calC, calendarName: `Gamma Calendar Name ${S}`, registryName: `Gamma Registry Name ${S}` });
    const audit = await platformTx((tx) => tx.platformAuditLog.findFirst({ where: { action: "ispy.publication_setup.reconciled" }, orderBy: { createdAt: "desc" }, select: { targetType: true } }));
    expect(audit?.targetType).toBe("job");
  });

  it("the reconcile job repairs only records whose push failed, not records merely saved last", async () => {
    // Saved last in Publication Setup, but no failed push: listed, never pushed.
    await setCalendar(ids.calB, { name: `Beta Edited ${S}` });
    // A failed push (as pushSetupToRegistry records it).
    await setCalendar(ids.calA, { name: `Alpha Repaired ${S}` });
    await platformTx((tx) => tx.platformAuditLog.create({ data: { action: "ispy.publication.setup_push_failed", targetType: "calendar_publication", targetId: ids.calA } }));
    const run = await reconcilePublicationSetup();
    expect(run.repaired).toBeGreaterThanOrEqual(1);
    expect((await registry(ids.pubB)).name).not.toBe(`Beta Edited ${S}`);
    expect(run.names.map((n) => n.calendarPublicationId)).toContain(ids.calB);
    const pub = await registry(ids.pubA);
    expect(pub.name).toBe(`Alpha Repaired ${S}`);
    expect(pub.aliases).toContain(`Alpha Setup ${S}`);
    expect((await reconcilePublicationSetup()).repaired).toBe(0);
  });

  describe("making a Publication Setup record: skips, races, automatic pushes and the 14-day catch-up", () => {
    const linkOf = (id: string) => platformTx((tx) => tx.ispyPublication.findUniqueOrThrow({ where: { id }, select: { linkedCalendarPublicationId: true, linkedOrganizationId: true } }));
    const newPub = (data: { name: string; code?: string; publisherId?: string; linkedOrganizationId?: string; createdAt?: Date }) =>
      platformTx(async (tx) => (await tx.ispyPublication.create({ data: { publisherId: ids.publisher, ...data } })).id);
    const made = { noBrand: "", taken: "", archived: "", mismatch: "", orgMismatch: "" };

    beforeAll(async () => {
      const db = rawPrisma();
      const org2 = await db.organization.create({ data: { name: `SS2 ${suffix}`, slug: `ss2-${suffix}`, planId: ids.plan, seatLimit: 5 } });
      await db.brand.create({ data: { organizationId: org2.id, name: "Two A", slug: `ss2a-${suffix}`, niche: "finance" } });
      await db.brand.create({ data: { organizationId: org2.id, name: "Two B", slug: `ss2b-${suffix}`, niche: "finance" } });
      ids.org2 = org2.id;
      ids.publisher2 = (await platformTx((tx) => tx.ispyPublisher.create({ data: { name: `Two House ${S}`, type: "INTERNAL", linkedOrganizationId: org2.id } }))).id;
    });

    it("skips with a typed warning, never linking or moving anything", async () => {
      // An organization with two brands, and nothing saying which one: setup_no_brand.
      made.noBrand = await newPub({ publisherId: ids.publisher2, name: `Brandless ${S}`, code: code("G") });
      expect(kinds(await pushRegistryToSetup(made.noBrand, null))).toEqual(["setup_no_brand"]);
      // Its code is Delta's record's, and that record is already another registry publication's: setup_record_taken.
      made.taken = await newPub({ name: `Delta Twin ${S}`, code: (await calendar(ids.calD)).code });
      expect(kinds(await pushRegistryToSetup(made.taken, null))).toEqual(["setup_record_taken"]);
      // Its code belongs to an archived record: calendar_code_clash (restore it there), never a second record.
      made.archived = await newPub({ name: `Epsilon Again ${S}`, code: code("E") });
      expect(kinds(await pushRegistryToSetup(made.archived, null))).toEqual(["calendar_code_clash"]);
      // Same name as a live record with another code: code_mismatch, and that record keeps its code.
      const kappa = await tenantDb(ids.org).calendarPublication.create({ data: { organizationId: ids.org, brandId: ids.brand, code: code("K"), name: `Kappa Letter ${S}`, slug: `kappa-${suffix}` } });
      made.mismatch = await newPub({ name: `Kappa Letter ${S}`, code: code("J") });
      const mismatch = await pushRegistryToSetup(made.mismatch, null);
      expect(kinds(mismatch)).toEqual(["code_mismatch"]);
      expect(mismatch.warnings[0]!.message).toContain(code("K"));
      expect((await calendar(kappa.id)).code).toBe(code("K"));
      // Linked to another organization than its publisher's: setup_org_mismatch, and its organization link stays.
      made.orgMismatch = await newPub({ name: `Wanderer ${S}`, code: code("W"), linkedOrganizationId: ids.org2 });
      expect(kinds(await pushRegistryToSetup(made.orgMismatch, null))).toEqual(["setup_org_mismatch"]);
      expect(await linkOf(made.orgMismatch)).toEqual({ linkedCalendarPublicationId: null, linkedOrganizationId: ids.org2 });
      for (const id of Object.values(made)) expect((await linkOf(id)).linkedCalendarPublicationId).toBeNull();
      expect(await tenantDb(ids.org).calendarPublication.count({ where: { brandId: ids.brand, code: { in: [code("J"), code("W")] } } })).toBe(0);
    });

    it("an automatic push (the auto-map job) never makes a record", async () => {
      const pub = await newPub({ name: `Automapped ${S}`, code: code("U") });
      const r = await pushRegistryToSetup(pub, null, "push", { createSetupRecord: false });
      expect(r.setupRecord).toEqual({ action: "none" });
      expect((await linkOf(pub)).linkedCalendarPublicationId).toBeNull();
      // Every push the auto-map job makes passes the flag.
      const source = readFileSync(new URL("../publications/auto-map.ts", import.meta.url), "utf8");
      const calls = source.match(/pushRegistryToSetup\([^)]*\)/g) ?? [];
      expect(calls.length).toBeGreaterThan(0);
      for (const call of calls) expect(call).toContain("createSetupRecord: false");
      await platformTx((tx) => tx.ispyPublication.update({ where: { id: pub }, data: { deletedAt: new Date() } }));
    });

    it("two saves at once make one record: the loser links it (or finds it linked)", async () => {
      const pub = await newPub({ name: `Racer ${S}`, code: code("R") });
      const both = await Promise.all([ensureSetupRecord(pub, null), ensureSetupRecord(pub, null)]);
      expect(both.map((r) => r.action).sort()).toEqual(["created", "none"]);
      expect(await tenantDb(ids.org).calendarPublication.count({ where: { brandId: ids.brand, code: code("R") } })).toBe(1);
      expect((await linkOf(pub)).linkedCalendarPublicationId).not.toBeNull();
    });

    it("the nightly job gives a record only to publications made in the last 14 days, and counts its skips", async () => {
      const recent = await newPub({ name: `Recent ${S}`, code: code("T") });
      const old = await newPub({ name: `Old Letter ${S}`, code: code("O"), createdAt: new Date(Date.now() - 30 * 86_400_000) });
      const run = await reconcilePublicationSetup();
      expect((await linkOf(recent)).linkedCalendarPublicationId).not.toBeNull();
      expect((await linkOf(old)).linkedCalendarPublicationId).toBeNull();
      expect(run.setupRecordsCreated).toBeGreaterThanOrEqual(1);
      const mine = run.skips.filter((k) => Object.values(made).includes(k.ispyPublicationId));
      expect(mine.map((k) => [k.ispyPublicationId, k.kind])).toEqual(
        expect.arrayContaining([
          [made.noBrand, "setup_no_brand"],
          [made.taken, "setup_record_taken"],
          [made.archived, "calendar_code_clash"],
          [made.mismatch, "code_mismatch"],
          [made.orgMismatch, "setup_org_mismatch"],
        ]),
      );
      expect(run.setupRecordsSkipped).toBe(run.skips.length);
      expect(run.setupRecordsSkipped).toBeGreaterThanOrEqual(5);
      const audit = await platformTx((tx) => tx.platformAuditLog.findFirst({ where: { action: "ispy.publication_setup.reconciled" }, orderBy: { createdAt: "desc" }, select: { metadata: true } }));
      expect(audit?.metadata).toMatchObject({ setupRecordsSkipped: run.setupRecordsSkipped });
      const warned = await platformTx((tx) => tx.platformAuditLog.findFirst({ where: { action: "ispy.publication_setup.sync_warning", targetId: made.mismatch }, select: { targetType: true, metadata: true } }));
      expect(warned).toMatchObject({ targetType: "ispy_publication", metadata: { kinds: ["code_mismatch"] } });
      // Again: the recent one is linked now, nothing new.
      expect((await reconcilePublicationSetup()).skips.filter((k) => k.ispyPublicationId === recent)).toEqual([]);
    });
  });
});
