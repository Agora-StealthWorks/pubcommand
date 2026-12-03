import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { platformTx, rawPrisma, tenantDb } from "@pubcommand/db";

// Outside a request: work scheduled for after the response is dropped (Brain notes).
vi.mock("next/server", () => ({ after: () => undefined }));

const { moveBrandPublications, loadMoveTargets, moveBrandNotice, foldEmptyBrand } = await import("./move-brand");

/**
 * "Move publications to another brand" (move-brand.ts): publications move to the picked brand (another publisher too)
 * with their lists, a publication whose Publication Setup record is in a PubCommand brand the target is not linked to
 * is skipped, the source brand stays, and the move is audited. Against the local database; creates what it needs.
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const suffix = randomBytes(4).toString("hex");
const S = suffix.toUpperCase();
const ids: Record<string, string> = {};

describe("moving a brand's publications to another brand", () => {
  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    const db = rawPrisma();
    const plan = await db.plan.create({ data: { key: `mv-${suffix}`, name: "Move test", seatLimit: 5, monthlyPriceCents: 0 } });
    const org = await db.organization.create({ data: { name: `Move House ${S}`, slug: `mv-${suffix}`, planId: plan.id, seatLimit: 5 } });
    const brand = await db.brand.create({ data: { organizationId: org.id, name: `Move Brand ${S}`, slug: `mv-${suffix}`, niche: "finance" } });
    const user = await db.user.create({ data: { email: `mv-${suffix}@example.com`, name: "Move staff" } });
    Object.assign(ids, { plan: plan.id, org: org.id, brand: brand.id, user: user.id });
    ids.brand3 = (await db.brand.create({ data: { organizationId: org.id, name: `Linked Empty PC ${S}`, slug: `mvl-${suffix}`, niche: "finance" } })).id;
    ids.brand2 = (await db.brand.create({ data: { organizationId: org.id, name: `Paradigm PC ${S}`, slug: `mvp-${suffix}`, niche: "finance" } })).id;
    ids.cal3 = (await tenantDb(org.id).calendarPublication.create({ data: { organizationId: org.id, brandId: brand.id, code: `AL${S.slice(0, 4)}`, name: `Alpha Letter ${S}`, slug: `al-${suffix}` } })).id;
    ids.issue = (await tenantDb(org.id).calendarIssue.create({ data: { organizationId: org.id, brandId: brand.id, publicationCode: `AL${S.slice(0, 4)}`, title: `Issue ${S}` } })).id;
    ids.editor = (await platformTx((tx) => tx.pubEditor.create({ data: { organizationId: org.id, brandId: brand.id, name: `Jim ${S}`, slug: `jim-${suffix}` } }))).id;
    await platformTx((tx) => tx.pubPublicationEditor.create({ data: { organizationId: org.id, publicationId: ids.cal3!, editorId: ids.editor! } }));
    ids.note = (await platformTx((tx) => tx.knowledgePage.create({ data: { organizationId: org.id, brandId: brand.id, title: `Alpha ${S}`, slug: `alpha-${suffix}`, body: "x", sourceRef: `pub:${ids.cal3}` } }))).id;
    ids.cal2 = (await tenantDb(org.id).calendarPublication.create({ data: { organizationId: org.id, brandId: brand.id, code: `MW${S.slice(0, 4)}`, name: `Setup Two ${S}`, slug: `mw-${suffix}` } })).id;
    ids.cal = (await tenantDb(org.id).calendarPublication.create({ data: { organizationId: org.id, brandId: brand.id, code: `MV${S.slice(0, 4)}`, name: `Setup Pub ${S}`, slug: `mv-${suffix}` } })).id;
    await platformTx(async (tx) => {
      ids.pubrA = (await tx.ispyPublisher.create({ data: { name: `Founders Publishing ${S}`, type: "COMPETITOR" } })).id;
      ids.pubrB = (await tx.ispyPublisher.create({ data: { name: `Paradigm Publishing ${S}`, type: "COMPETITOR" } })).id;
      ids.from = (await tx.ispyBrand.create({ data: { publisherId: ids.pubrA, name: `Founders ${S}` } })).id;
      ids.into = (await tx.ispyBrand.create({ data: { publisherId: ids.pubrB, name: `Paradigm ${S}` } })).id;
      ids.health = (await tx.ispyBrand.create({ data: { publisherId: (await tx.ispyPublisher.create({ data: { name: `Health ${S}`, type: "COMPETITOR", feed: "HEALTH" } })).id, name: `Health Brand ${S}` } })).id;
      ids.p1 = (await tx.ispyPublication.create({ data: { publisherId: ids.pubrA, brandId: ids.from, name: `Letter One ${S}` } })).id;
      ids.p2 = (await tx.ispyPublication.create({ data: { publisherId: ids.pubrA, brandId: ids.from, name: `Letter Two ${S}`, linkedCalendarPublicationId: ids.cal, linkedBrandId: ids.brand } })).id;
      // Pub code clash: P3 has a code Paradigm's publisher already uses.
      ids.taken = (await tx.ispyPublication.create({ data: { publisherId: ids.pubrB, name: `Taken ${S}`, code: `TK${S.slice(0, 4)}` } })).id;
      ids.p3 = (await tx.ispyPublication.create({ data: { publisherId: ids.pubrA, brandId: ids.from, name: `Letter Three ${S}`, code: `TK${S.slice(0, 4)}` } })).id;
      // A record-linked publication moving to the brand linked to its record, under the organization's publisher.
      ids.pubrOrg = (await tx.ispyPublisher.create({ data: { name: `Org Publishing ${S}`, type: "INTERNAL", linkedOrganizationId: ids.org } })).id;
      ids.orgFrom = (await tx.ispyBrand.create({ data: { publisherId: ids.pubrOrg, name: `Org Old ${S}` } })).id;
      // One brand record: a linked registry brand has its organization brand's id.
      ids.orgInto = (await tx.ispyBrand.create({ data: { id: ids.brand, publisherId: ids.pubrOrg, name: `Org New ${S}`, linkedBrandId: ids.brand } })).id;
      ids.p4 = (await tx.ispyPublication.create({ data: { publisherId: ids.pubrOrg, brandId: ids.orgFrom, name: `Letter Four ${S}`, linkedCalendarPublicationId: ids.cal2, linkedBrandId: ids.brand, linkedOrganizationId: ids.org } })).id;
      // A removed publication of Founders (fold across publishers must not give it Paradigm's brand).
      ids.gone = (await tx.ispyPublication.create({ data: { publisherId: ids.pubrA, brandId: ids.from, name: `Gone Letter ${S}`, deletedAt: new Date() } })).id;
      // An empty brand linked to a PubCommand brand: never folded.
      ids.linkedEmpty = (await tx.ispyBrand.create({ data: { id: ids.brand3, publisherId: ids.pubrA, name: `Linked Empty ${S}`, linkedBrandId: ids.brand3 } })).id;
      // Record move: Founders Org brand (unlinked) holds Alpha Letter, whose record is in Move Brand; the target is
      // linked to another PubCommand brand of the same organization.
      ids.tfFrom = (await tx.ispyBrand.create({ data: { publisherId: ids.pubrOrg, name: `TF ${S}` } })).id;
      ids.ppInto = (await tx.ispyBrand.create({ data: { id: ids.brand2, publisherId: ids.pubrOrg, name: `PP ${S}`, linkedBrandId: ids.brand2 } })).id;
      ids.p5 = (await tx.ispyPublication.create({ data: { publisherId: ids.pubrOrg, brandId: ids.tfFrom, name: `Alpha Letter ${S}`, code: `AL${S.slice(0, 4)}`, linkedCalendarPublicationId: ids.cal3, linkedBrandId: ids.brand, linkedOrganizationId: ids.org } })).id;
      ids.l1 = (await tx.ispyList.create({ data: { publisherId: ids.pubrA, publicationId: ids.p1, name: `Letter One Daily ${S}` } })).id;
    });
  });

  afterAll(async () => {
    await platformTx(async (tx) => {
      await tx.ispyList.deleteMany({ where: { id: ids.l1 } });
      await tx.ispyPublication.deleteMany({ where: { name: { endsWith: S } } });
      await tx.ispyBrand.deleteMany({ where: { name: { endsWith: S } } });
      await tx.ispyPublisher.deleteMany({ where: { name: { endsWith: S } } });
    });
    const db = rawPrisma();
    await tenantDb(ids.org).calendarIssue.deleteMany({ where: { id: ids.issue } });
    await platformTx(async (tx) => {
      await tx.knowledgePage.deleteMany({ where: { id: ids.note } });
      await tx.pubPublicationEditor.deleteMany({ where: { editorId: ids.editor } });
      await tx.pubEditor.deleteMany({ where: { id: ids.editor } });
    });
    await tenantDb(ids.org).calendarPublication.deleteMany({ where: { id: { in: [ids.cal, ids.cal2, ids.cal3] } } });
    await db.platformAuditLog.deleteMany({ where: { actorId: ids.user } }).catch(() => undefined);
    await db.user.deleteMany({ where: { id: ids.user } });
    await db.brand.deleteMany({ where: { id: { in: [ids.brand, ids.brand2, ids.brand3] } } });
    await db.organization.deleteMany({ where: { id: ids.org } });
    await db.plan.deleteMany({ where: { id: ids.plan } });
  });

  it("offers the other brands of the same feed", async () => {
    const targets = await loadMoveTargets(ids.from);
    const found = new Set(targets.map((t) => t.id));
    expect(found.has(ids.into)).toBe(true);
    expect(found.has(ids.from)).toBe(false);
    expect(found.has(ids.health)).toBe(false);
  });

  it("refuses the same brand and another feed", async () => {
    expect(await moveBrandPublications(ids.from, ids.from, ids.user)).toMatchObject({ ok: false });
    expect(await moveBrandPublications(ids.from, ids.health, ids.user)).toMatchObject({ ok: false });
  });

  it("moves the publications it can, with their lists, and names the ones it can't", async () => {
    const result = await moveBrandPublications(ids.from, ids.into, ids.user);
    expect(result).toMatchObject({ ok: true, moved: [`Letter One ${S}`] });
    if (!result.ok) return;
    expect(result.skipped.map((s) => s.name).sort()).toEqual([`Letter Three ${S}`, `Letter Two ${S}`]);
    expect(moveBrandNotice(result)).toContain("Moved 1 publication");

    const [p1, p2, l1, from] = await platformTx((tx) =>
      Promise.all([
        tx.ispyPublication.findUnique({ where: { id: ids.p1 }, select: { brandId: true, publisherId: true } }),
        tx.ispyPublication.findUnique({ where: { id: ids.p2 }, select: { brandId: true, linkedCalendarPublicationId: true } }),
        tx.ispyList.findUnique({ where: { id: ids.l1 }, select: { publisherId: true } }),
        tx.ispyBrand.findUnique({ where: { id: ids.from }, select: { deletedAt: true } }),
      ]),
    );
    expect(p1).toEqual({ brandId: ids.into, publisherId: ids.pubrB });
    expect(l1?.publisherId).toBe(ids.pubrB);
    expect(p2).toEqual({ brandId: ids.from, linkedCalendarPublicationId: ids.cal });
    expect(from?.deletedAt).toBeNull();

    const audit = await platformTx((tx) => tx.platformAuditLog.findFirst({ where: { action: "ispy.brand.publications_moved", targetId: ids.from }, select: { targetType: true, metadata: true } }));
    expect(audit).toMatchObject({ targetType: "ispy_brand", metadata: { into: ids.into, moved: 1, skipped: 2 } });
    const p3 = await platformTx((tx) => tx.ispyPublication.findUnique({ where: { id: ids.p3 }, select: { brandId: true, publisherId: true } }));
    expect(p3).toEqual({ brandId: ids.from, publisherId: ids.pubrA });
  });

  it("moves a publication with a Publication Setup record to the brand linked to that record", async () => {
    const result = await moveBrandPublications(ids.orgFrom, ids.orgInto, ids.user);
    expect(result).toMatchObject({ ok: true, moved: [`Letter Four ${S}`], skipped: [] });
    const p4 = await platformTx((tx) => tx.ispyPublication.findUnique({ where: { id: ids.p4 }, select: { brandId: true, linkedCalendarPublicationId: true } }));
    expect(p4).toEqual({ brandId: ids.orgInto, linkedCalendarPublicationId: ids.cal2 });
  });

  it("folds an emptied brand into another: removed, its name kept as an alias", async () => {
    // Founders still has Letter Two and Letter Three (skipped above): refused.
    expect(await foldEmptyBrand(ids.from, ids.into, ids.user)).toMatchObject({ ok: false });
    // Org Old is empty after the record move: folded.
    const result = await foldEmptyBrand(ids.orgFrom, ids.orgInto, ids.user);
    expect(result).toMatchObject({ ok: true, aliasesAdded: [`Org Old ${S}`] });
    const [from, into] = await platformTx((tx) =>
      Promise.all([
        tx.ispyBrand.findUnique({ where: { id: ids.orgFrom }, select: { deletedAt: true } }),
        tx.ispyBrand.findUnique({ where: { id: ids.orgInto }, select: { aliases: true, deletedAt: true } }),
      ]),
    );
    expect(from?.deletedAt).not.toBeNull();
    expect(into).toEqual({ aliases: [`Org Old ${S}`], deletedAt: null });
    const audit = await platformTx((tx) => tx.platformAuditLog.findFirst({ where: { action: "ispy.brand.merged", targetId: ids.orgFrom }, select: { metadata: true } }));
    expect(audit?.metadata).toMatchObject({ into: ids.orgInto, intoName: `Org New ${S}`, fromName: `Org Old ${S}`, via: "fold" });
  });

  it("refuses a linked brand, and a cross-publisher fold drops the brand from removed publications", async () => {
    expect(await foldEmptyBrand(ids.linkedEmpty, ids.into, ids.user)).toMatchObject({ ok: false });
    // Empty Founders of its last live publications, then fold it into Paradigm (another publisher).
    await platformTx((tx) => tx.ispyPublication.updateMany({ where: { brandId: ids.from, deletedAt: null }, data: { brandId: null } }));
    expect(await foldEmptyBrand(ids.from, ids.into, ids.user)).toMatchObject({ ok: true, aliasesAdded: [`Founders ${S}`] });
    const gone = await platformTx((tx) => tx.ispyPublication.findUnique({ where: { id: ids.gone }, select: { brandId: true, publisherId: true } }));
    expect(gone).toEqual({ brandId: null, publisherId: ids.pubrA });
  });

  it("moves a publication with its Setup record (and its issues) to the target's PubCommand brand, then folds", async () => {
    const result = await moveBrandPublications(ids.tfFrom, ids.ppInto, ids.user);
    expect(result).toMatchObject({ ok: true, moved: [`Alpha Letter ${S}`], skipped: [] });
    const [p5, cal3, issue] = await Promise.all([
      platformTx((tx) => tx.ispyPublication.findUnique({ where: { id: ids.p5 }, select: { brandId: true, linkedCalendarPublicationId: true } })),
      platformTx((tx) => tx.calendarPublication.findUnique({ where: { id: ids.cal3 }, select: { brandId: true } })),
      platformTx((tx) => tx.calendarIssue.findUnique({ where: { id: ids.issue }, select: { brandId: true } })),
    ]);
    expect(p5).toEqual({ brandId: ids.ppInto, linkedCalendarPublicationId: ids.cal3 });
    expect(cal3?.brandId).toBe(ids.brand2);
    expect(issue?.brandId).toBe(ids.brand2);
    const [editor, note] = await platformTx((tx) => Promise.all([
      tx.pubEditor.findUnique({ where: { id: ids.editor }, select: { brandId: true } }),
      tx.knowledgePage.findUnique({ where: { id: ids.note }, select: { brandId: true } }),
    ]));
    expect(editor?.brandId).toBe(ids.brand2);
    expect(note?.brandId).toBe(ids.brand2);
    expect(await foldEmptyBrand(ids.tfFrom, ids.ppInto, ids.user)).toMatchObject({ ok: true });
  });
});
