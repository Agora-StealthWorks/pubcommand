import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { platformTx, rawPrisma, tenantDb } from "@pubcommand/db";

// Outside a request: work scheduled for after the response is dropped (Brain teaching, website refreshes).
vi.mock("next/server", () => ({ after: () => undefined }));

const { linkOrganizationToPublisher } = await import("../publications/link");
const { setGuruPublicationRole } = await import("../publications/edit");
const { ensureSetupEditorsForOrganization } = await import("./setup-editors");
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
    await rawPrisma().organization.deleteMany({ where: { id: ids.org } });
    await platformTx(async (tx) => {
      await tx.ispyGuru.deleteMany({ where: { name: { endsWith: ` ${S}` } } });
      await tx.ispyPublisher.deleteMany({ where: { id: ids.publisher } });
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
    // Bob and Cat: Beta's brand, both co-editors. Fay: her publication's registry brand, no link.
    const roles = first.filter((e) => e.ispyGuruId === ids.bob || e.ispyGuruId === ids.cat).map((e) => e.publicationLinks);
    expect(roles).toEqual([[{ publicationId: ids.calB, role: "co-editor" }], [{ publicationId: ids.calB, role: "co-editor" }]]);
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
});
