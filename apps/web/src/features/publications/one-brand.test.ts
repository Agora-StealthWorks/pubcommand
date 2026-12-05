import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { platformTx, rawPrisma, seedContentRestrictions } from "@pubcommand/db";

// Outside a request: work scheduled for after the response is dropped (Brain notes).
vi.mock("next/server", () => ({ after: () => undefined }));

const { unifyBrandIds, currentBrandId, brandDrift } = await import("./one-brand");
const { foldEmptyBrand } = await import("./move-brand");
const { ensureIspyBrand } = await import("../ispy/structure");
const { foldPublisherIntoBrand } = await import("../ispy/merge");

/**
 * One brand record (one-brand.ts): a linked registry brand takes its organization brand's id (old ids redirect), and a
 * brand of an organization folds together with its organization brand: notes and editors move, the organization brand
 * is removed, and a brand that still has its own data (a form) is refused. Against the local database.
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const suffix = randomBytes(4).toString("hex");
const S = suffix.toUpperCase();
const ids: Record<string, string> = {};

describe("one brand record", () => {
  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    const db = rawPrisma();
    const plan = await db.plan.create({ data: { key: `ob-${suffix}`, name: "One brand test", seatLimit: 5, monthlyPriceCents: 0 } });
    const org = await db.organization.create({ data: { name: `One Brand Org ${S}`, slug: `ob-${suffix}`, planId: plan.id, seatLimit: 5 } });
    const user = await db.user.create({ data: { email: `ob-${suffix}@example.com`, name: "One brand staff" } });
    const mk = async (name: string, slug: string) => (await db.brand.create({ data: { organizationId: org.id, name, slug, niche: "finance" } })).id;
    Object.assign(ids, { plan: plan.id, org: org.id, user: user.id });
    ids.keep = await mk(`Paradigm ${S}`, `obk-${suffix}`);
    ids.old = await mk(`Founders ${S}`, `obo-${suffix}`);
    ids.busy = await mk(`Busy ${S}`, `obb-${suffix}`);
    await platformTx(async (tx) => {
      ids.publisher = (await tx.ispyPublisher.create({ data: { name: `One Brand House ${S}`, type: "INTERNAL", linkedOrganizationId: org.id } })).id;
      // Old-style pairs: registry rows with their own ids, linked to the organization brands.
      ids.keepReg = (await tx.ispyBrand.create({ data: { publisherId: ids.publisher, name: `Paradigm ${S}`, linkedBrandId: ids.keep } })).id;
      ids.oldReg = (await tx.ispyBrand.create({ data: { publisherId: ids.publisher, name: `Founders ${S}`, linkedBrandId: ids.old } })).id;
      ids.busyReg = (await tx.ispyBrand.create({ data: { publisherId: ids.publisher, name: `Busy ${S}`, linkedBrandId: ids.busy } })).id;
      ids.note = (await tx.knowledgePage.create({ data: { organizationId: org.id, brandId: ids.old, title: `Founders note ${S}`, slug: `obn-${suffix}`, body: "x", sourceRef: `test:${suffix}` } })).id;
      ids.editor = (await tx.pubEditor.create({ data: { organizationId: org.id, brandId: ids.old, name: `Jim ${S}`, slug: `jim-${suffix}` } })).id;
      // The busy brand also has a note: a refused fold must leave it where it is.
      ids.busyNote = (await tx.knowledgePage.create({ data: { organizationId: org.id, brandId: ids.busy, title: `Busy note ${S}`, slug: `obbn-${suffix}`, body: "x" } })).id;
      ids.form = (await tx.form.create({ data: { organizationId: org.id, brandId: ids.busy, title: `Busy form ${S}`, slug: `obf-${suffix}` } })).id;
      // Content restrictions: both brands have the starting list (as every brand does); the old brand also has its own
      // entry and a Publication Setup record with an item restricted to Pro and that entry.
      for (const b of [ids.keep!, ids.old!, ids.busy!]) await seedContentRestrictions(tx, org.id, b);
      ids.oldPro = (await tx.calendarContentRestriction.findFirstOrThrow({ where: { brandId: ids.old, name: "Pro" } })).id;
      ids.oldOwn = (await tx.calendarContentRestriction.create({ data: { organizationId: org.id, brandId: ids.old, name: "Founders VIP", sortOrder: 2 } })).id;
      await tx.calendarPublication.create({ data: { organizationId: org.id, brandId: ids.old, code: `FV${S.slice(0, 4)}`, name: `Founders Letter ${S}` } });
      ids.item = (await tx.calendarIssue.create({ data: { organizationId: org.id, brandId: ids.old, publicationCode: `FV${S.slice(0, 4)}`, title: `Restricted ${S}` } })).id;
      await tx.calendarIssueRestriction.createMany({ data: [ids.oldPro, ids.oldOwn].map((restrictionId) => ({ issueId: ids.item!, restrictionId, organizationId: org.id })) });
    });
  });

  afterAll(async () => {
    await platformTx(async (tx) => {
      await tx.form.deleteMany({ where: { id: ids.form } });
      await tx.pubEditor.deleteMany({ where: { id: ids.editor } });
      await tx.knowledgePage.deleteMany({ where: { id: { in: [ids.note!, ids.busyNote!] } } });
      await tx.ispyBrand.deleteMany({ where: { publisherId: ids.publisher } });
      await tx.ispyPublisher.deleteMany({ where: { id: ids.publisher } });
    });
    const db = rawPrisma();
    await db.brand.deleteMany({ where: { organizationId: ids.org } });
    await db.organization.deleteMany({ where: { id: ids.org } });
    await db.user.deleteMany({ where: { id: ids.user } });
    await db.plan.deleteMany({ where: { id: ids.plan } });
  });

  it("gives linked registry brands their organization brand's id; the old id redirects", async () => {
    const changed = await platformTx((tx) => unifyBrandIds(tx, ids.user!, [ids.keepReg!, ids.oldReg!, ids.busyReg!]));
    expect(changed.map((c) => c.to).sort()).toEqual([ids.keep, ids.old, ids.busy].sort());
    expect(await platformTx((tx) => tx.ispyBrand.findUnique({ where: { id: ids.keep }, select: { linkedBrandId: true } }))).toEqual({ linkedBrandId: ids.keep });
    expect(await currentBrandId(ids.keepReg!)).toBe(ids.keep);
    expect((await brandDrift()).filter((d) => [ids.keep, ids.old, ids.busy].includes(d.brandId))).toEqual([]);
  });

  it("refuses to fold a brand whose organization brand still has its own data", async () => {
    const result = await foldEmptyBrand(ids.busy!, ids.keep!, ids.user!);
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining("1 forms") });
    expect(await rawPrisma().brand.count({ where: { id: ids.busy } })).toBe(1);
    // Nothing moved: the refusal rolled the fold back.
    expect(await platformTx((tx) => tx.knowledgePage.findUnique({ where: { id: ids.busyNote }, select: { brandId: true } }))).toEqual({ brandId: ids.busy });
  });

  it("folds a brand with its organization brand: notes and editors move, both rows go", async () => {
    const result = await foldEmptyBrand(ids.old!, ids.keep!, ids.user!);
    expect(result).toMatchObject({ ok: true, aliasesAdded: [`Founders ${S}`] });
    const [note, editor, orgBrand, reg] = await platformTx((tx) =>
      Promise.all([
        tx.knowledgePage.findUnique({ where: { id: ids.note }, select: { brandId: true } }),
        tx.pubEditor.findUnique({ where: { id: ids.editor }, select: { brandId: true } }),
        tx.brand.findUnique({ where: { id: ids.old }, select: { id: true } }),
        tx.ispyBrand.findUnique({ where: { id: ids.old }, select: { deletedAt: true, linkedBrandId: true } }),
      ]),
    );
    expect(note?.brandId).toBe(ids.keep);
    expect(editor?.brandId).toBe(ids.keep);
    expect(orgBrand).toBeNull();
    expect(reg?.deletedAt).not.toBeNull();
    expect(reg?.linkedBrandId).toBeNull();
    // Content restrictions: the item moved and keeps both, now on the kept brand's list (Pro merged by name, the old
    // brand's own entry moved there); nothing is left on the old brand.
    const links = await platformTx((tx) => tx.calendarIssueRestriction.findMany({ where: { issueId: ids.item }, select: { restrictionId: true } }));
    const entries = await platformTx((tx) => tx.calendarContentRestriction.findMany({ where: { id: { in: links.map((l) => l.restrictionId) } }, select: { brandId: true, name: true } }));
    expect(entries.map((e) => [e.brandId, e.name]).sort()).toEqual([[ids.keep, "Founders VIP"], [ids.keep, "Pro"]].sort());
    const kept = await platformTx((tx) => tx.calendarContentRestriction.findMany({ where: { brandId: ids.keep }, select: { name: true } }));
    expect(kept.map((e) => e.name).sort()).toEqual(["Founders VIP", "Pro", "Unlimited"]);
    expect(await platformTx((tx) => tx.calendarIssue.findUnique({ where: { id: ids.item }, select: { brandId: true } }))).toEqual({ brandId: ids.keep });
    // The fold's audit row says what happened to the list: the item's record move made "Founders VIP" on the kept
    // brand, so all three old entries merged by name.
    const audit = await rawPrisma().auditLog.findFirstOrThrow({ where: { organizationId: ids.org, action: "brand.deleted", targetId: ids.old }, select: { metadata: true } });
    expect(audit.metadata).toMatchObject({ via: "fold", restrictionsMerged: 3, restrictionsMoved: [], restrictionsRevived: [] });
  });

  it("a role limited to the brand blocks the fold", async () => {
    const db = rawPrisma();
    const lone = await db.brand.create({ data: { organizationId: ids.org!, name: `Lone ${S}`, slug: `obl-${suffix}`, niche: "finance" } });
    await platformTx((tx) => tx.ispyBrand.create({ data: { id: lone.id, publisherId: ids.publisher!, name: `Lone ${S}`, linkedBrandId: lone.id } }));
    const role = await db.role.create({ data: { organizationId: ids.org!, name: `Lone role ${S}`, slug: `obr-${suffix}`, brandId: lone.id } });
    const result = await foldEmptyBrand(lone.id, ids.keep!, ids.user!);
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining("roles limited to it") });
    await db.role.deleteMany({ where: { id: role.id } });
  });

  it("makes a registry brand even when a removed one still holds the organization brand's id", async () => {
    const db = rawPrisma();
    const pc = await db.brand.create({ data: { organizationId: ids.org!, name: `Reused ${S}`, slug: `obru-${suffix}`, niche: "finance" } });
    await platformTx((tx) => tx.ispyBrand.create({ data: { id: pc.id, publisherId: ids.publisher!, name: `Old Reused ${S}`, deletedAt: new Date() } }));
    const made = await platformTx((tx) => ensureIspyBrand(tx, ids.publisher!, pc.id));
    expect(made).toBe(pc.id);
    expect(await platformTx((tx) => tx.ispyBrand.findUnique({ where: { id: pc.id }, select: { deletedAt: true, linkedBrandId: true } }))).toEqual({ deletedAt: null, linkedBrandId: pc.id });
  });

  it("folding a publisher with one linked brand into another publisher keeps that brand's id", async () => {
    const db = rawPrisma();
    const pc = await db.brand.create({ data: { organizationId: ids.org!, name: `Folded Pub ${S}`, slug: `obfp-${suffix}`, niche: "finance" } });
    const [from, into] = await platformTx(async (tx) => {
      const f = (await tx.ispyPublisher.create({ data: { name: `Folded Pub ${S}`, type: "COMPETITOR" } })).id;
      const t = (await tx.ispyPublisher.create({ data: { name: `Parent Pub ${S}`, type: "COMPETITOR" } })).id;
      await tx.ispyBrand.create({ data: { id: pc.id, publisherId: f, name: `Folded Pub ${S}`, linkedBrandId: pc.id } });
      return [f, t];
    });
    const brandId = await platformTx((tx) => foldPublisherIntoBrand(tx, from, into));
    expect(brandId).toBe(pc.id);
    expect(await platformTx((tx) => tx.ispyBrand.findUnique({ where: { id: pc.id }, select: { publisherId: true, deletedAt: true } }))).toEqual({ publisherId: into, deletedAt: null });
    await platformTx(async (tx) => {
      await tx.ispyBrand.deleteMany({ where: { id: pc.id } });
      await tx.ispyPublisher.deleteMany({ where: { id: { in: [from, into] } } });
    });
  });
});
