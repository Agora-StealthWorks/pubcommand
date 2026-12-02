import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { platformTx, rawPrisma, tenantDb } from "@pubcommand/db";

// Outside a request: work scheduled for after the response is dropped (Brain notes).
vi.mock("next/server", () => ({ after: () => undefined }));

const { moveBrandPublications, loadMoveTargets, moveBrandNotice } = await import("./move-brand");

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
      ids.orgInto = (await tx.ispyBrand.create({ data: { publisherId: ids.pubrOrg, name: `Org New ${S}`, linkedBrandId: ids.brand } })).id;
      ids.p4 = (await tx.ispyPublication.create({ data: { publisherId: ids.pubrOrg, brandId: ids.orgFrom, name: `Letter Four ${S}`, linkedCalendarPublicationId: ids.cal2, linkedBrandId: ids.brand, linkedOrganizationId: ids.org } })).id;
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
    await tenantDb(ids.org).calendarPublication.deleteMany({ where: { id: { in: [ids.cal, ids.cal2] } } });
    await db.platformAuditLog.deleteMany({ where: { actorId: ids.user } }).catch(() => undefined);
    await db.user.deleteMany({ where: { id: ids.user } });
    await db.brand.deleteMany({ where: { id: ids.brand } });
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
});
