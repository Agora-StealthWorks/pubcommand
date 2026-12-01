import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { platformTx, rawPrisma, tenantDb } from "@pubcommand/db";

// Outside a request: work scheduled for after the response is dropped.
vi.mock("next/server", () => ({ after: () => undefined }));

const { runAutoMap, loadMappingReview } = await import("./auto-map");
const { setGuruPublicationRole, confirmGuruPublisher } = await import("./edit");
const { syncRecordNote, recordNoteKey } = await import("./brain-notes");

/**
 * publications.auto-map against the local database, scoped to the publishers and gurus it creates: the dry run writes
 * nothing; the real run sets guru publishers (most links, editor links double; curated when uncontradicted),
 * upgrades contributor links to editor (Setup editor, name, only guru), fills a single list code, audits each change,
 * never overwrites a person's choice, and a second run changes nothing. Also: the role CHECK constraint, switching a
 * role from a profile, confirming a mapped publisher, and no Brain note for a contributor-only guru. No seed data.
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const suffix = randomBytes(4).toString("hex");
const S = suffix.toUpperCase();
const C = S.slice(0, 5);
const ids = {
  plan: "", org: "", brand: "", user: "", cal: "",
  ox: "", pa: "", al: "",
  o1: "", o2: "", o3: "", p1: "", setupPub: "", named: "", coded: "", clash: "", holder: "",
  major: "", tie: "", staffCleared: "", curated: "", contradicted: "", crowd: "", contributor: "",
};

const scope = () => ({ publisherIds: [ids.ox, ids.pa, ids.al], guruIds: [ids.major, ids.tie, ids.staffCleared, ids.curated, ids.contradicted, ids.crowd, ids.contributor] });
const curated = () => [
  { name: `Curated Person ${S}`, publisher: `Altimetry ${S}` },
  { name: `Contradicted Person ${S}`, publisher: `Altimetry ${S}` },
  { name: `Tie Person ${S}`, publisher: `Altimetry ${S}` },
];
const guruRow = (id: string) => platformTx((tx) => tx.ispyGuru.findUniqueOrThrow({ where: { id }, select: { publisherId: true, publisherSource: true } }));
const linkRow = (guruId: string, publicationId: string) => platformTx((tx) => tx.ispyGuruPublication.findUniqueOrThrow({ where: { guruId_publicationId: { guruId, publicationId } }, select: { role: true, source: true } }));

describe("publications.auto-map", () => {
  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    const db = rawPrisma();
    const plan = await db.plan.create({ data: { key: `am-${suffix}`, name: "Auto-map test", seatLimit: 5, monthlyPriceCents: 0 } });
    const org = await db.organization.create({ data: { name: `Map House ${S}`, slug: `am-${suffix}`, planId: plan.id, seatLimit: 5 } });
    const brand = await db.brand.create({ data: { organizationId: org.id, name: `Map Brand ${S}`, slug: `am-${suffix}` } });
    const user = await db.user.create({ data: { email: `am-${suffix}@example.com`, name: "Map staff" } });
    Object.assign(ids, { plan: plan.id, org: org.id, brand: brand.id, user: user.id });
    const t = tenantDb(org.id);
    ids.cal = (await t.calendarPublication.create({ data: { organizationId: org.id, brandId: brand.id, code: `S${C}`, name: `Setup Letter ${S}`, slug: `setup-${suffix}` } })).id;
    await platformTx(async (tx) => {
      ids.ox = (await tx.ispyPublisher.create({ data: { name: `Oxford Map ${S}`, type: "COMPETITOR" } })).id;
      ids.pa = (await tx.ispyPublisher.create({ data: { name: `Paradigm Map ${S}`, type: "COMPETITOR" } })).id;
      ids.al = (await tx.ispyPublisher.create({ data: { name: `Altimetry ${S}`, type: "COMPETITOR" } })).id;
      const p = (publisherId: string, name: string, extra: Record<string, unknown> = {}) => tx.ispyPublication.create({ data: { publisherId, name, ...extra } }).then((r) => r.id);
      ids.o1 = await p(ids.ox, `Ox One ${S}`);
      ids.o2 = await p(ids.ox, `Ox Two ${S}`);
      ids.o3 = await p(ids.ox, `Ox Three ${S}`);
      ids.p1 = await p(ids.pa, `Pa One ${S}`);
      ids.setupPub = await p(ids.pa, `Setup Letter ${S}`, { linkedCalendarPublicationId: ids.cal });
      ids.named = await p(ids.pa, `The Majorly${C} Report`);
      ids.coded = await p(ids.ox, `Coded ${S}`);
      ids.clash = await p(ids.ox, `Clash ${S}`);
      ids.holder = await p(ids.ox, `Holder ${S}`, { code: `H${C}` });
      const list = (publicationId: string, publisherId: string, code: string) => tx.ispyList.create({ data: { publisherId, publicationId, name: `List ${code} ${S}`, editorialPubCode: code } });
      await list(ids.coded, ids.ox, `c${C.toLowerCase()} `);
      await list(ids.coded, ids.ox, `C${C}`);
      await list(ids.clash, ids.ox, `H${C}`);
      const g = (name: string, extra: Record<string, unknown> = {}) => tx.ispyGuru.create({ data: { name, ...extra } }).then((r) => r.id);
      ids.major = await g(`Ann Majorly${C}`);
      ids.tie = await g(`Tie Person ${S}`);
      ids.staffCleared = await g(`Cleared Person ${S}`, { publisherSource: "staff" });
      ids.curated = await g(`Curated Person ${S}`);
      ids.contradicted = await g(`Contradicted Person ${S}`);
      ids.crowd = await g(`Crowd Person ${S}`, { publisherId: ids.ox, publisherSource: "staff" });
      ids.contributor = await g(`Only Contributor ${S}`, { publisherId: ids.ox, publisherSource: "staff" });
      const l = (guruId: string, publicationId: string, role = "contributor", source = "auto") => tx.ispyGuruPublication.create({ data: { guruId, publicationId, role, source } });
      // major: Oxford 3 contributor links (3) vs Paradigm: p1 contributor + Setup editor (→ editor) + name (→ editor) = 5.
      for (const pub of [ids.o1, ids.o2, ids.o3, ids.p1, ids.setupPub, ids.named]) await l(ids.major, pub);
      // tie: Oxford 2 vs Paradigm 2 → review (the curated suggestion applies: no majority).
      for (const pub of [ids.o1, ids.o2, ids.p1]) await l(ids.tie, pub);
      await l(ids.tie, ids.named, "contributor", "staff"); // a person's contributor link: never upgraded.
      // cleared by a person: never set.
      await l(ids.staffCleared, ids.o1);
      // contradicted: an Oxford editor link (2) and a Paradigm contributor link (1): too few links to decide, but an
      // Oxford majority, so the curated Altimetry suggestion goes to review.
      await l(ids.contradicted, ids.o1, "editor");
      await l(ids.contradicted, ids.p1);
      // crowd keeps every publication from being "only guru" territory.
      for (const pub of [ids.o1, ids.o2, ids.o3, ids.p1, ids.setupPub, ids.named]) await l(ids.crowd, pub);
      await l(ids.contributor, ids.o3, "contributor", "staff");
    });
    const editor = await t.pubEditor.create({ data: { organizationId: org.id, brandId: brand.id, name: `Ann Majorly${C}`, slug: `ann-${suffix}`, ispyGuruId: ids.major } });
    await t.pubPublicationEditor.create({ data: { organizationId: org.id, publicationId: ids.cal, editorId: editor.id, role: "lead" } });
  });

  afterAll(async () => {
    const guruIds = scope().guruIds;
    await rawPrisma().organization.deleteMany({ where: { id: ids.org } });
    await rawPrisma().plan.deleteMany({ where: { id: ids.plan } });
    await platformTx(async (tx) => {
      await tx.ispyGuru.deleteMany({ where: { id: { in: guruIds } } });
      await tx.ispyPublisher.deleteMany({ where: { id: { in: [ids.ox, ids.pa, ids.al] } } });
      await tx.mainBrainNote.deleteMany({ where: { key: { startsWith: "registry:" }, title: { contains: S } } });
      await tx.mainBrainNote.deleteMany({ where: { key: { in: guruIds.map((id) => `registry:guru:${id}`) } } });
    });
    await rawPrisma().user.deleteMany({ where: { id: ids.user } });
  });

  it("allows only editor and contributor, defaulting to contributor", async () => {
    await expect(platformTx((tx) => tx.$executeRaw`UPDATE ispy_guru_publications SET role = 'lead' WHERE guru_id = ${ids.crowd}::uuid`)).rejects.toThrow();
    const made = await platformTx(async (tx) => {
      await tx.ispyGuruPublication.create({ data: { guruId: ids.curated, publicationId: ids.holder } });
      const row = await tx.ispyGuruPublication.findUniqueOrThrow({ where: { guruId_publicationId: { guruId: ids.curated, publicationId: ids.holder } } });
      await tx.ispyGuruPublication.delete({ where: { guruId_publicationId: { guruId: ids.curated, publicationId: ids.holder } } });
      return row;
    });
    expect(made).toMatchObject({ role: "contributor", source: "auto" });
  });

  it("a dry run decides everything and writes nothing", async () => {
    const before = await platformTx((tx) => tx.platformAuditLog.count({ where: { targetId: { in: scope().guruIds } } }));
    const r = await runAutoMap({ dryRun: true, scope: scope(), curated: curated() });
    expect(r).toMatchObject({ dryRun: true, publishersSet: 3, publishersFromLinks: 1, publishersCurated: 2, codesSet: 1 });
    expect(r.rolesUpgraded).toBe(2);
    expect((await guruRow(ids.major)).publisherId).toBeNull();
    expect((await linkRow(ids.major, ids.setupPub)).role).toBe("contributor");
    expect((await platformTx((tx) => tx.ispyPublication.findUniqueOrThrow({ where: { id: ids.coded } }))).code).toBeNull();
    expect(await platformTx((tx) => tx.platformAuditLog.count({ where: { targetId: { in: scope().guruIds } } }))).toBe(before);
  });

  it("applies the high-confidence changes, audited, and leaves the rest for review", async () => {
    const r = await runAutoMap({ scope: scope(), curated: curated() });
    expect(r).toMatchObject({ dryRun: false, rolesUpgraded: 2, publishersSet: 3, publishersFromLinks: 1, publishersCurated: 2, codesSet: 1, skippedChanged: 0 });
    // Roles: Setup lead and name in the publication → editor; a person's contributor link stays.
    expect(await linkRow(ids.major, ids.setupPub)).toEqual({ role: "editor", source: "auto" });
    expect(await linkRow(ids.major, ids.named)).toEqual({ role: "editor", source: "auto" });
    expect(await linkRow(ids.major, ids.o1)).toEqual({ role: "contributor", source: "auto" });
    expect(await linkRow(ids.tie, ids.named)).toEqual({ role: "contributor", source: "staff" });
    // Publishers: editor links weigh double (Paradigm 5 beats Oxford 3); the tie takes its curated publisher.
    expect(await guruRow(ids.major)).toEqual({ publisherId: ids.pa, publisherSource: "auto" });
    expect(await guruRow(ids.tie)).toEqual({ publisherId: ids.al, publisherSource: "curated" });
    expect(await guruRow(ids.curated)).toEqual({ publisherId: ids.al, publisherSource: "curated" });
    expect(await guruRow(ids.staffCleared)).toEqual({ publisherId: null, publisherSource: "staff" });
    expect((await guruRow(ids.contradicted)).publisherId).toBeNull();
    expect(r.plan.reviewGurus.map((g) => [g.guruId, g.reason])).toEqual([[ids.contradicted, "curated_contradicted"]]);
    // Codes: the one list code (normalized); the clash stays empty and goes to review.
    const pubs = await platformTx((tx) => tx.ispyPublication.findMany({ where: { id: { in: [ids.coded, ids.clash] } }, select: { id: true, code: true } }));
    expect(Object.fromEntries(pubs.map((p) => [p.id, p.code]))).toEqual({ [ids.coded]: `C${C}`, [ids.clash]: null });
    expect(r.plan.reviewPublications.find((p) => p.publicationId === ids.clash)).toMatchObject({ reason: "code_clash", suggestion: `H${C}` });
    // Audits: one per change, plus the run summary.
    const audits = await platformTx((tx) => tx.platformAuditLog.findMany({ where: { action: { in: ["ispy.guru.publisher_mapped", "ispy.guru.role_mapped", "ispy.publication.code_mapped"] }, targetId: { in: [...scope().guruIds, ids.coded] } }, select: { action: true, targetType: true, metadata: true } }));
    expect(audits.filter((a) => a.action === "ispy.guru.publisher_mapped")).toHaveLength(3);
    expect(audits.filter((a) => a.action === "ispy.guru.role_mapped").every((a) => a.targetType === "ispy_guru")).toBe(true);
    expect(audits.find((a) => a.action === "ispy.publication.code_mapped")).toMatchObject({ targetType: "ispy_publication", metadata: { code: `C${C}` } });
    expect(audits.find((a) => a.action === "ispy.guru.publisher_mapped" && (a.metadata as { source?: string }).source === "curated")).toBeTruthy();
  });

  it("is idempotent: a second run changes nothing; the run summary is audited on the job", async () => {
    const r = await runAutoMap({ scope: scope(), curated: curated() });
    expect(r).toMatchObject({ rolesUpgraded: 0, publishersSet: 0, codesSet: 0, skippedChanged: 0 });
    const summary = await platformTx((tx) => tx.platformAuditLog.findFirst({ where: { action: "publications.auto_map.run" }, orderBy: { createdAt: "desc" }, select: { targetType: true, targetId: true } }));
    expect(summary).toEqual({ targetType: "job", targetId: "publications.auto-map" });
  });

  it("the migration marks publishers a person saved before it as the staff's", async () => {
    const [saved, cleared, profileOnly] = await platformTx(async (tx) => {
      const g = (name: string, publisherId: string | null) => tx.ispyGuru.create({ data: { name: `${name} ${S}`, publisherId } }).then((r) => r.id);
      return [await g("Saved Before", ids.ox), await g("Cleared Before", null), await g("Profile Only", null)];
    });
    await platformTx(async (tx) => {
      await tx.platformAuditLog.create({ data: { action: "ispy.guru.updated", targetType: "ispy_guru", targetId: saved } });
      await tx.platformAuditLog.create({ data: { action: "ispy.guru.created", targetType: "ispy_guru", targetId: cleared } });
      await tx.platformAuditLog.create({ data: { action: "ispy.guru.updated", targetType: "ispy_guru", targetId: profileOnly, metadata: { via: "profile" } } });
    });
    // Re-run the migration (it is idempotent), statement by statement.
    const sql = readFileSync(new URL("../../../../../packages/db/prisma/schema/migrations/20261201170000_guru_roles_and_mapping/migration.sql", import.meta.url), "utf8");
    const statements = sql.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n").split(/;\s*\n/).map((s) => s.trim()).filter(Boolean);
    await platformTx(async (tx) => {
      for (const statement of statements) await tx.$executeRawUnsafe(statement);
    });
    expect((await guruRow(saved)).publisherSource).toBe("staff");
    expect(await guruRow(cleared)).toEqual({ publisherId: null, publisherSource: "staff" });
    expect((await guruRow(profileOnly)).publisherSource).toBeNull();
    // The job leaves the cleared one alone even with a clear link.
    await platformTx((tx) => tx.ispyGuruPublication.create({ data: { guruId: cleared, publicationId: ids.o3 } }));
    const r = await runAutoMap({ dryRun: true, scope: { publisherIds: scope().publisherIds, guruIds: [cleared, profileOnly] } });
    expect(r.plan.publishers).toEqual([]);
    await platformTx((tx) => tx.ispyGuru.deleteMany({ where: { id: { in: [saved, cleared, profileOnly] } } }));
  });

  it("a role a person switches is theirs; confirming a mapped publisher clears the check", async () => {
    expect(await setGuruPublicationRole(ids.user, ids.major, ids.named, "contributor")).toMatchObject({ ok: true });
    expect(await linkRow(ids.major, ids.named)).toEqual({ role: "contributor", source: "staff" });
    expect(await setGuruPublicationRole(ids.user, ids.major, ids.named, "lead")).toMatchObject({ ok: false });
    const r = await runAutoMap({ scope: scope(), curated: curated() });
    expect(r.rolesUpgraded).toBe(0);
    expect((await linkRow(ids.major, ids.named)).role).toBe("contributor");
    const audit = await platformTx((tx) => tx.platformAuditLog.findFirst({ where: { action: "ispy.guru.role_changed", targetId: ids.major }, select: { targetType: true, metadata: true } }));
    expect(audit).toMatchObject({ targetType: "ispy_guru", metadata: { from: "editor", to: "contributor" } });

    expect(await confirmGuruPublisher(ids.user, ids.major)).toMatchObject({ ok: true });
    expect(await guruRow(ids.major)).toEqual({ publisherId: ids.pa, publisherSource: "staff" });
    const review = await loadMappingReview();
    expect(review.toCheck.some((c) => c.guruId === ids.major)).toBe(false);
    expect(review.toCheck.find((c) => c.guruId === ids.curated)).toMatchObject({ source: "curated" });
  });

  it("a contributor-only guru gets no Brain note; an editor does", async () => {
    expect(await syncRecordNote("guru", ids.contributor)).toBe("missing");
    // The run already wrote the mapped editor's note; it is kept up to date.
    expect(["created", "updated", "unchanged"]).toContain(await syncRecordNote("guru", ids.major));
    expect(await platformTx((tx) => tx.mainBrainNote.findUnique({ where: { key: recordNoteKey("guru", ids.major) }, select: { deletedAt: true } }))).toEqual({ deletedAt: null });
    const note = await platformTx((tx) => tx.mainBrainNote.findUnique({ where: { key: recordNoteKey("publication", ids.o3) }, select: { id: true } }));
    expect(note).toBeNull();
    expect(await syncRecordNote("publication", ids.o3)).toBe("created");
    const body = (await platformTx((tx) => tx.mainBrainNote.findUniqueOrThrow({ where: { key: recordNoteKey("publication", ids.o3) }, select: { body: true } }))).body;
    // Contributors (email attribution only) never count as gurus: not in the note at all.
    expect(body).not.toContain("## Contributors");
    expect(body).not.toContain(`Only Contributor ${S}`);
    expect(body).not.toContain(`registry:guru:${ids.contributor}`);
  });
});
