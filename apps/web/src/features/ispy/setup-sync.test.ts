import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { platformTx, rawPrisma, tenantDb } from "@pubcommand/db";
import { clearRegistryCache } from "../promo-model/registry-links";
import { linkEditorToGuru, pushRegistryToSetup, pushSetupToRegistry, reconcilePublicationSetup } from "./setup-sync";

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
  guru: "", namesake: "", loner: "", editor: "", stranger: "", solo: "", issue: "",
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
    await rawPrisma().organization.deleteMany({ where: { id: ids.org } });
    await rawPrisma().plan.deleteMany({ where: { id: ids.plan } });
    await platformTx(async (tx) => {
      await tx.ispyGuru.deleteMany({ where: { id: { in: [ids.guru, ids.namesake, ids.loner] } } });
      await tx.ispyPublisher.deleteMany({ where: { id: { in: [ids.publisher, ids.other] } } });
    });
    clearRegistryCache();
  });

  const calendar = async (id: string) => (await tenantDb(ids.org).calendarPublication.findFirst({ where: { id }, select: { name: true, code: true, tier: true, pubType: true } }))!;
  const registry = (id: string) => platformTx((tx) => tx.ispyPublication.findUniqueOrThrow({ where: { id }, select: { name: true, code: true, aliases: true } }));
  const setRegistry = (id: string, data: { name?: string; code?: string | null }) => platformTx((tx) => tx.ispyPublication.update({ where: { id }, data }));
  const setCalendar = (id: string, data: { name?: string; code?: string }) => tenantDb(ids.org).calendarPublication.updateMany({ where: { id }, data });

  it("a registry save updates the record's name and code, re-points its issues and fills an empty tier", async () => {
    await setRegistry(ids.pubA, { name: `Alpha Renamed ${S}`, code: code("N") });
    const r = await pushRegistryToSetup(ids.pubA, null);
    expect(r.warnings).toEqual([]);
    expect(await calendar(ids.calA)).toMatchObject({ name: `Alpha Renamed ${S}`, code: code("N"), tier: "Front-end", pubType: null });
    const issue = await tenantDb(ids.org).calendarIssue.findFirst({ where: { id: ids.issue }, select: { publicationCode: true } });
    expect(issue?.publicationCode).toBe(code("N"));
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
    expect(record).toEqual({ name: `Microcap ${S}`, code: code("M"), tier: "Back-end", active: true });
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
    expect(second).toMatchObject({ registryCodesFilled: 0, tiersFilled: 0, repaired: 0, issuesRepointed: 0, editorsLinked: 0, guruPublicationsAdded: 0 });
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
});
