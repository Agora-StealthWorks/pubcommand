import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { platformTx, Prisma, rawPrisma, tenantDb } from "@pubcommand/db";

// Outside a request: work scheduled for after the response is dropped (Brain teaching, website refreshes).
vi.mock("next/server", () => ({ after: () => undefined }));
const { notifyBrandSites } = vi.hoisted(() => ({ notifyBrandSites: vi.fn(async () => undefined) }));
vi.mock("../websites/api", async (importOriginal) => ({ ...(await importOriginal<Record<string, unknown>>()), notifyBrandSites }));

const { linkOrganizationToPublisher } = await import("../publications/link");
const { setGuruPublicationRole } = await import("../publications/edit");
const { ensureSetupEditorsForGuru, ensureSetupEditorsForOrganization, withRetry } = await import("./setup-editors");
const { forWebsite, websiteHiddenEditorIds } = await import("../websites/editors");
const { getEditors, getPublications } = await import("../pubsetup/read");
const { reconcilePublicationSetup } = await import("./setup-sync");
const { unlinkEditorRecord } = await import("../pubsetup/records");
const { contributorEditorIds, wikiLists } = await import("../wiki/data");
const { clearRegistryCache } = await import("../promo-model/registry-links");

/**
 * Registry gurus → Publication Setup editors against the local database: Link to publisher brings every editor guru of
 * the publisher in (into the brand of the recorded publication it edits and linked to it, else its publication's brand,
 * else the brand named like the publisher), reuses a same-name editor instead of duplicating it, skips contributor-only
 * and ignored gurus, is idempotent, never re-links an editor staff unlinked, follows a guru made editor later (console
 * and the nightly job), and the wiki hides editors that are contributor-only gurus. Creates everything it needs.
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const suffix = randomBytes(4).toString("hex");
const S = suffix.toUpperCase();
const ids = {
  plan: "", org: "", user: "", brandFirst: "", brandMain: "", calA: "", calB: "", publisher: "", pubA: "", pubB: "", pubC: "",
  ann: "", bob: "", cat: "", dan: "", eve: "", fay: "", gus: "", hal: "", ivy: "", annEditor: "",
  org2: "", brand2: "", publisher2: "",
};
const code = (letter: string) => `${letter}${S.slice(0, 6)}`;

const editorsOf = (brandId: string) =>
  tenantDb(ids.org).pubEditor.findMany({ where: { brandId }, select: { id: true, name: true, ispyGuruId: true, publicationLinks: { select: { publicationId: true, role: true } } } });

describe("registry gurus become Publication Setup editors", () => {
  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    const db = rawPrisma();
    const plan = await db.plan.create({ data: { key: `se-${suffix}`, name: "Setup editors test", seatLimit: 5, monthlyPriceCents: 0 } });
    const org = await db.organization.create({ data: { name: `Ed House ${S}`, slug: `se-${suffix}`, planId: plan.id, seatLimit: 5 } });
    // Made first, so the "first brand" fallback would pick it: the brand named like the publisher must win.
    const brandFirst = await db.brand.create({ data: { organizationId: org.id, name: `First Brand ${S}`, slug: `se-first-${suffix}`, niche: "finance", createdAt: new Date(Date.now() - 60_000) } });
    const brandMain = await db.brand.create({ data: { organizationId: org.id, name: `Ed House ${S}`, slug: `se-main-${suffix}`, niche: "finance" } });
    const user = await db.user.create({ data: { email: `se-${suffix}@example.com`, name: "Setup editors staff" } });
    Object.assign(ids, { plan: plan.id, org: org.id, user: user.id, brandFirst: brandFirst.id, brandMain: brandMain.id });
    const t = tenantDb(org.id);
    ids.calA = (await t.calendarPublication.create({ data: { organizationId: org.id, brandId: brandMain.id, code: code("A"), name: `Alpha Letter ${S}`, slug: `alpha-${suffix}` } })).id;
    ids.calB = (await t.calendarPublication.create({ data: { organizationId: org.id, brandId: brandFirst.id, code: code("B"), name: `Beta Letter ${S}`, slug: `beta-${suffix}` } })).id;
    // A staff-made editor with Ann's name (other case): reused, not duplicated.
    ids.annEditor = (await t.pubEditor.create({ data: { organizationId: org.id, brandId: brandMain.id, name: `ann lead ${S}`, slug: `ann-${suffix}`, shortBio: "Written by staff." } })).id;
    await platformTx(async (tx) => {
      ids.publisher = (await tx.ispyPublisher.create({ data: { name: `Ed House ${S}`, type: "INTERNAL" } })).id;
      const p = { publisherId: ids.publisher };
      ids.pubA = (await tx.ispyPublication.create({ data: { ...p, name: `Alpha Letter ${S}`, code: code("A"), linkedCalendarPublicationId: ids.calA } })).id;
      ids.pubB = (await tx.ispyPublication.create({ data: { ...p, name: `Beta Letter ${S}`, code: code("B"), linkedCalendarPublicationId: ids.calB } })).id;
      // No pub code: it cannot get a Setup record. Its registry brand link points at the first brand.
      ids.pubC = (await tx.ispyPublication.create({ data: { ...p, name: `Gamma Unrecorded ${S}`, linkedBrandId: brandFirst.id } })).id;
      const guru = async (name: string, extra: Record<string, unknown> = {}) => (await tx.ispyGuru.create({ data: { name: `${name} ${S}`, publisherId: ids.publisher, ...extra } })).id;
      ids.ann = await guru("Ann Lead");
      ids.bob = await guru("Bob Co");
      ids.cat = await guru("Cat Two");
      ids.dan = await guru("Dan Contrib");
      ids.eve = await guru("Eve Ignored", { isIgnored: true });
      ids.fay = await guru("Fay Unrecorded");
      ids.gus = await guru("Gus Nolinks");
      ids.hal = await guru("Hal Later");
      ids.ivy = await guru("Ivy Nightly");
      const link = (guruId: string, publicationId: string, role: string) => tx.ispyGuruPublication.create({ data: { guruId, publicationId, role, source: "staff" } });
      await link(ids.ann, ids.pubA, "editor");
      await link(ids.bob, ids.pubB, "editor");
      await link(ids.cat, ids.pubB, "editor");
      await link(ids.dan, ids.pubA, "contributor");
      await link(ids.eve, ids.pubA, "editor");
      await link(ids.fay, ids.pubC, "editor");
      await link(ids.hal, ids.pubA, "contributor");
      await link(ids.ivy, ids.pubA, "contributor");
    });
    clearRegistryCache();
  });

  afterAll(async () => {
    await rawPrisma().organization.deleteMany({ where: { id: { in: [ids.org, ids.org2].filter(Boolean) } } });
    await platformTx(async (tx) => {
      await tx.ispyGuru.deleteMany({ where: { name: { endsWith: ` ${S}` } } });
      await tx.ispyPublisher.deleteMany({ where: { id: { in: [ids.publisher, ids.publisher2].filter(Boolean) } } });
    });
    await rawPrisma().plan.deleteMany({ where: { id: ids.plan } });
    await rawPrisma().user.deleteMany({ where: { id: ids.user } });
    clearRegistryCache();
  });

  it("Link to publisher brings every editor guru in, in the right brand, linked to its records", async () => {
    const result = await linkOrganizationToPublisher({ organizationId: ids.org, publisherId: ids.publisher, actorId: ids.user });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // Editors: Ann, Bob, Cat (recorded), Fay (unrecorded), Gus (no links). Contributors: Dan, Hal, Ivy. Eve is ignored.
    expect(result.editors).toMatchObject({ editorGurus: 5, contributors: 3, withoutRecord: 2, created: 4, matched: 1, linked: 3, skipped: [] });

    const main = await editorsOf(ids.brandMain);
    const first = await editorsOf(ids.brandFirst);
    // Ann: the staff editor is reused (now linked to the guru) and is Alpha's only editor, so lead.
    expect(main.find((e) => e.id === ids.annEditor)).toMatchObject({ ispyGuruId: ids.ann, publicationLinks: [{ publicationId: ids.calA, role: "lead" }] });
    // Gus has no publication: the brand named like the publisher, no link.
    expect(main.find((e) => e.ispyGuruId === ids.gus)).toMatchObject({ name: `Gus Nolinks ${S}`, publicationLinks: [] });
    expect(main).toHaveLength(2);
    // Bob and Cat: Beta's brand. Beta had no editors: Bob (first by name) leads, Cat co-edits. Fay: her publication's registry brand, no link.
    expect(first.find((e) => e.ispyGuruId === ids.bob)?.publicationLinks).toEqual([{ publicationId: ids.calB, role: "lead" }]);
    expect(first.find((e) => e.ispyGuruId === ids.cat)?.publicationLinks).toEqual([{ publicationId: ids.calB, role: "co-editor" }]);
    expect(first.find((e) => e.ispyGuruId === ids.fay)).toMatchObject({ name: `Fay Unrecorded ${S}`, publicationLinks: [] });
    expect(first).toHaveLength(3);
    // Contributor-only and ignored gurus never become editors.
    const guruIds = [...main, ...first].map((e) => e.ispyGuruId);
    for (const id of [ids.dan, ids.eve, ids.hal, ids.ivy]) expect(guruIds).not.toContain(id);
    // The staff editor keeps what staff wrote.
    expect((await tenantDb(ids.org).pubEditor.findUniqueOrThrow({ where: { id: ids.annEditor }, select: { organizationId: true, shortBio: true } })).shortBio).toBe("Written by staff.");

    // Audited on the organization like a staff-made editor.
    const audits = await tenantDb(ids.org).auditLog.findMany({ where: { action: { in: ["pubsetup.editor.created", "pubsetup.editor.linked", "pubsetup.editor.guru_linked"] } }, select: { action: true, targetType: true } });
    expect(audits.filter((a) => a.action === "pubsetup.editor.created")).toHaveLength(4);
    expect(audits.filter((a) => a.action === "pubsetup.editor.linked").every((a) => a.targetType === "calendar_publication")).toBe(true);
    expect(audits.filter((a) => a.action === "pubsetup.editor.guru_linked")).toEqual([{ action: "pubsetup.editor.guru_linked", targetType: "pubsetup_editor" }]);
  });

  it("is idempotent", async () => {
    const again = await linkOrganizationToPublisher({ organizationId: ids.org, publisherId: ids.publisher, actorId: ids.user });
    expect(again.ok && again.editors).toMatchObject({ editorGurus: 5, created: 0, matched: 0, linked: 0 });
    expect(await tenantDb(ids.org).pubEditor.count({ where: { organizationId: ids.org } })).toBe(5);
  });

  it("never links again an editor staff took off a record", async () => {
    const bob = (await tenantDb(ids.org).pubEditor.findFirst({ where: { ispyGuruId: ids.bob }, select: { id: true } }))!;
    expect(await unlinkEditorRecord({ organizationId: ids.org, brandId: ids.brandFirst, actorId: ids.user }, ids.calB, bob.id)).toBe(true);
    const r = await ensureSetupEditorsForOrganization(ids.org, null, "test");
    expect(r).toMatchObject({ created: 0, linked: 0 });
    expect(r.skipped).toEqual([{ guruId: ids.bob, name: `Bob Co ${S}`, reason: "unlinked_by_staff" }]);
    expect(await tenantDb(ids.org).pubPublicationEditor.count({ where: { editorId: bob.id } })).toBe(0);
  });

  it("a guru made an editor later becomes an editor (console role change and the nightly job)", async () => {
    const made = await setGuruPublicationRole(ids.user, ids.hal, ids.pubA, "editor");
    expect(made).toMatchObject({ ok: true });
    const hal = (await tenantDb(ids.org).pubEditor.findFirst({ where: { ispyGuruId: ids.hal }, select: { brandId: true, publicationLinks: { select: { publicationId: true, role: true } } } }))!;
    // Alpha already has Ann: co-editor.
    expect(hal).toEqual({ brandId: ids.brandMain, publicationLinks: [{ publicationId: ids.calA, role: "co-editor" }] });

    // Made an editor without a console save (an import, the auto-map job): the nightly job brings it in.
    await platformTx((tx) => tx.ispyGuruPublication.update({ where: { guruId_publicationId: { guruId: ids.ivy, publicationId: ids.pubA } }, data: { role: "editor" } }));
    const run = await reconcilePublicationSetup();
    expect(run.setupEditorsCreated).toBeGreaterThanOrEqual(1);
    const ivy = (await tenantDb(ids.org).pubEditor.findFirst({ where: { ispyGuruId: ids.ivy }, select: { publicationLinks: { select: { publicationId: true } } } }))!;
    expect(ivy.publicationLinks).toEqual([{ publicationId: ids.calA }]);
    expect((await reconcilePublicationSetup()).setupEditorsCreated).toBe(0);
  });

  it("the wiki hides editors that are contributor-only gurus", async () => {
    // A staff-made editor linked to a contributor-only guru (Dan).
    const dan = await tenantDb(ids.org).pubEditor.create({ data: { organizationId: ids.org, brandId: ids.brandMain, name: `Dan Contrib ${S}`, slug: `dan-${suffix}`, ispyGuruId: ids.dan } });
    expect([...(await contributorEditorIds([dan.id, ids.annEditor]))]).toEqual([dan.id]);
    const lists = await wikiLists(ids.org, ids.brandMain);
    const names = lists.editors.map((e) => e.name);
    expect(names).toContain(`ann lead ${S}`);
    expect(names).not.toContain(`Dan Contrib ${S}`);
  });

  // --- Helpers for the tests below: a guru of the publisher, and a Setup record linked to a new registry publication.
  const newGuru = (name: string) => platformTx(async (tx) => (await tx.ispyGuru.create({ data: { name: `${name} ${S}`, publisherId: ids.publisher } })).id);
  const linkGuru = (guruId: string, publicationId: string) => platformTx((tx) => tx.ispyGuruPublication.create({ data: { guruId, publicationId, role: "editor", source: "staff" } }));
  const recordedPublication = async (letter: string, brandId: string) => {
    const cal = await tenantDb(ids.org).calendarPublication.create({ data: { organizationId: ids.org, brandId, code: code(letter), name: `${letter} Letter ${S}`, slug: `${letter.toLowerCase()}-${suffix}` } });
    const pub = await platformTx((tx) => tx.ispyPublication.create({ data: { publisherId: ids.publisher, name: `${letter} Letter ${S}`, code: code(letter), linkedCalendarPublicationId: cal.id } }));
    return { calId: cal.id, pubId: pub.id };
  };
  const editorsOfGuru = (guruId: string) =>
    rawPrisma().pubEditor.findMany({ where: { ispyGuruId: guruId }, select: { id: true, organizationId: true, brandId: true, deletedAt: true, source: true, publicationLinks: { select: { publicationId: true, role: true } } } });

  it("retries a pass once after a unique violation (a concurrent save made the same editor first)", async () => {
    let calls = 0;
    const p2002 = new Prisma.PrismaClientKnownRequestError("Unique constraint failed", { code: "P2002", clientVersion: "test" });
    expect(await withRetry(async () => (++calls === 1 ? Promise.reject(p2002) : "second"))).toBe("second");
    expect(calls).toBe(2);
    await expect(withRetry(async () => Promise.reject(new Error("other")))).rejects.toThrow("other");
  });

  it("never re-creates an archived editor or a guru whose namesake staff archived", async () => {
    const gus = (await editorsOfGuru(ids.gus))[0]!;
    await tenantDb(ids.org).pubEditor.updateMany({ where: { id: gus.id }, data: { deletedAt: new Date() } });
    // An archived staff-made namesake of a new guru.
    const jon = await newGuru("Jon Archived");
    await tenantDb(ids.org).pubEditor.create({ data: { organizationId: ids.org, brandId: ids.brandMain, name: `Jon Archived ${S}`, slug: `jon-${suffix}`, deletedAt: new Date() } });
    const r = await ensureSetupEditorsForOrganization(ids.org, null, "test");
    expect(r.created).toBe(0);
    expect(r.skipped).toEqual(expect.arrayContaining([{ guruId: ids.gus, name: `Gus Nolinks ${S}`, reason: "archived" }, { guruId: jon, name: `Jon Archived ${S}`, reason: "archived" }]));
    expect(await editorsOfGuru(ids.gus)).toHaveLength(1);
    expect(await editorsOfGuru(jon)).toHaveLength(0);
    await tenantDb(ids.org).pubEditor.updateMany({ where: { id: gus.id }, data: { deletedAt: null } });
  });

  it("leaves several same-name editors (ambiguous) for staff", async () => {
    const kim = await newGuru("Kim Twin");
    const t = tenantDb(ids.org);
    await t.pubEditor.create({ data: { organizationId: ids.org, brandId: ids.brandMain, name: `Kim Twin ${S}`, slug: `kim-a-${suffix}` } });
    await t.pubEditor.create({ data: { organizationId: ids.org, brandId: ids.brandMain, name: `kim twin ${S}`, slug: `kim-b-${suffix}` } });
    const r = await ensureSetupEditorsForOrganization(ids.org, null, "test");
    expect(r.created + r.matched).toBe(0);
    expect(r.skipped).toContainEqual({ guruId: kim, name: `Kim Twin ${S}`, reason: "ambiguous" });
    expect(await editorsOfGuru(kim)).toHaveLength(0);
  });

  it("brand websites leave out a registry-made editor until it has a short bio (staff-made editors unchanged)", async () => {
    const fay = (await editorsOfGuru(ids.fay))[0]!;
    expect(fay.source).toBe("publications_registry");
    // A staff-made editor with no bio keeps showing.
    const plain = await tenantDb(ids.org).pubEditor.create({ data: { organizationId: ids.org, brandId: ids.brandFirst, name: `Plain Staff ${S}`, slug: `plain-${suffix}` } });
    expect([...(await websiteHiddenEditorIds(ids.org, [fay.id, ids.annEditor, plain.id]))]).toEqual([fay.id]);
    // On the site: out of the editor list and out of its publications' editor lists (Bob and Cat on Beta have no bio).
    const site = await forWebsite(ids.org, await getEditors(ids.org, ids.brandFirst, { activeOnly: true }), await getPublications(ids.org, ids.brandFirst, { activeOnly: true }));
    const shown = site.editors.map((e) => e.id);
    expect(shown).toContain(plain.id);
    expect(shown).not.toContain(fay.id);
    expect(site.publications.find((p) => p.id === ids.calB)?.editors ?? []).toEqual([]);
    await tenantDb(ids.org).pubEditor.updateMany({ where: { id: fay.id }, data: { shortBio: "Fay writes about gamma." } });
    expect((await websiteHiddenEditorIds(ids.org, [fay.id])).size).toBe(0);
  });

  it("one editor per guru: a fallback editor moves to the brand of a record the guru later edits", async () => {
    const lou = await newGuru("Lou Move");
    await linkGuru(lou, ids.pubC);
    await ensureSetupEditorsForOrganization(ids.org, null, "test");
    const before = await editorsOfGuru(lou);
    expect(before).toMatchObject([{ brandId: ids.brandFirst, publicationLinks: [] }]);
    // Lou now edits a recorded publication in the other brand.
    const d = await recordedPublication("D", ids.brandMain);
    await linkGuru(lou, d.pubId);
    const r = await ensureSetupEditorsForOrganization(ids.org, null, "test");
    expect(r).toMatchObject({ created: 0, linked: 1 });
    expect(await editorsOfGuru(lou)).toMatchObject([{ id: before[0]!.id, brandId: ids.brandMain, publicationLinks: [{ publicationId: d.calId, role: "lead" }] }]);
    expect(await tenantDb(ids.org).auditLog.count({ where: { action: "pubsetup.editor.moved", targetId: before[0]!.id } })).toBe(1);
  });

  it("a guru save only touches that guru", async () => {
    const e = await recordedPublication("E", ids.brandMain);
    const max = await newGuru("Max Filter");
    const ned = await newGuru("Ned Filter");
    await linkGuru(max, e.pubId);
    await linkGuru(ned, e.pubId);
    expect(await ensureSetupEditorsForGuru(ned, ids.user, "guru_saved")).toMatchObject({ created: 1, linked: 1 });
    expect(await editorsOfGuru(max)).toHaveLength(0);
    // Ned was the record's first editor: lead. Max, saved later, co-edits.
    expect((await editorsOfGuru(ned))[0]!.publicationLinks).toEqual([{ publicationId: e.calId, role: "lead" }]);
    await ensureSetupEditorsForGuru(max, ids.user, "guru_saved");
    expect((await editorsOfGuru(max))[0]!.publicationLinks).toEqual([{ publicationId: e.calId, role: "co-editor" }]);
  });

  it("keeps organizations apart: each gets only its own publisher's gurus", async () => {
    const db = rawPrisma();
    const org2 = await db.organization.create({ data: { name: `Other House ${S}`, slug: `se2-${suffix}`, planId: ids.plan, seatLimit: 5 } });
    const brand2 = await db.brand.create({ data: { organizationId: org2.id, name: `Other House ${S}`, slug: `se2-main-${suffix}`, niche: "finance" } });
    Object.assign(ids, { org2: org2.id, brand2: brand2.id });
    const zed = await platformTx(async (tx) => {
      ids.publisher2 = (await tx.ispyPublisher.create({ data: { name: `Other House ${S}`, type: "INTERNAL", linkedOrganizationId: org2.id } })).id;
      const pub = await tx.ispyPublication.create({ data: { publisherId: ids.publisher2, name: `Zeta Letter ${S}` } });
      const g = await tx.ispyGuru.create({ data: { name: `Zed Other ${S}`, publisherId: ids.publisher2 } });
      await tx.ispyGuruPublication.create({ data: { guruId: g.id, publicationId: pub.id, role: "editor", source: "staff" } });
      return g.id;
    });
    await ensureSetupEditorsForOrganization(ids.org, null, "test");
    expect(await editorsOfGuru(zed)).toHaveLength(0);
    const r2 = await ensureSetupEditorsForOrganization(org2.id, null, "test");
    expect(r2).toMatchObject({ editorGurus: 1, created: 1 });
    expect((await editorsOfGuru(zed)).map((e) => e.organizationId)).toEqual([org2.id]);
    const inOrg2 = await db.pubEditor.findMany({ where: { organizationId: org2.id }, select: { ispyGuruId: true } });
    expect(inOrg2.map((e) => e.ispyGuruId)).toEqual([zed]);
  });

  it("a nightly run with nothing new writes no audits and refreshes no websites", async () => {
    await ensureSetupEditorsForOrganization(ids.org, null, "reconcile");
    const audits = await tenantDb(ids.org).auditLog.count();
    notifyBrandSites.mockClear();
    const r = await ensureSetupEditorsForOrganization(ids.org, null, "reconcile");
    expect(r).toMatchObject({ created: 0, matched: 0, linked: 0 });
    expect(await tenantDb(ids.org).auditLog.count()).toBe(audits);
    expect(notifyBrandSites).not.toHaveBeenCalled();
  });
});
