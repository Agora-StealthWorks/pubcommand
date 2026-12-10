import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { platformTx, rawPrisma, tenantDb } from "@pubcommand/db";
import { wikiPublication } from "./data";

/**
 * The wiki's publication page finds its promos by id: a promo linked to the registry publication whose
 * linked_calendar_publication_id is this Publication Setup record shows even with no product text; a promo linked to
 * another publication does not show even when its old product text names this one; a promo with no registry link
 * still matches on its product text. Creates everything it needs (no seed data).
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const suffix = randomBytes(4).toString("hex");
const S = suffix.toUpperCase().slice(0, 5);
const CODE = `W${S}`;
const ids = { plan: "", org: "", brand: "", cal: "", other: "", publisher: "", ispyPub: "", ispyOther: "", linked: "", stale: "", legacy: "", unrelated: "", elsewhereOrg: "", elsewhere: "", platformOnly: "", elsewhereOwn: "", otherBrand: "" };

describe("wiki publication promos", () => {
  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    const db = rawPrisma();
    const plan = await db.plan.create({ data: { key: `wk-${suffix}`, name: "Wiki test", seatLimit: 5, monthlyPriceCents: 0 } });
    const org = await db.organization.create({ data: { name: `Wiki ${suffix}`, slug: `wk-${suffix}`, planId: plan.id, seatLimit: 5 } });
    const brand = await db.brand.create({ data: { organizationId: org.id, name: "Wiki", slug: `wk-${suffix}`, niche: "finance" } });
    Object.assign(ids, { plan: plan.id, org: org.id, brand: brand.id });
    const t = tenantDb(org.id);
    ids.cal = (await t.calendarPublication.create({ data: { organizationId: org.id, brandId: brand.id, code: CODE, name: `Wiki Letter ${S}`, slug: `wiki-${suffix}` } })).id;
    ids.other = (await t.calendarPublication.create({ data: { organizationId: org.id, brandId: brand.id, code: `X${S}`, name: `Other Letter ${S}`, slug: `other-${suffix}` } })).id;
    await platformTx(async (tx) => {
      ids.publisher = (await tx.ispyPublisher.create({ data: { name: `Wiki House ${S}`, type: "INTERNAL", linkedOrganizationId: org.id } })).id;
      ids.ispyPub = (await tx.ispyPublication.create({ data: { publisherId: ids.publisher, name: `Wiki Letter ${S}`, code: CODE, linkedCalendarPublicationId: ids.cal } })).id;
      ids.ispyOther = (await tx.ispyPublication.create({ data: { publisherId: ids.publisher, name: `Other Letter ${S}`, linkedCalendarPublicationId: ids.other } })).id;
    });
    const promo = async (title: string, data: Record<string, unknown>) => (await t.promo.create({ data: { organizationId: org.id, brandId: brand.id, title, ...data } })).id;
    ids.linked = await promo(`Linked ${S}`, { publicationRefId: ids.ispyPub });
    ids.stale = await promo(`Stale text ${S}`, { product: CODE, publicationRefId: ids.ispyOther });
    ids.legacy = await promo(`Legacy text ${S}`, { product: CODE });
    ids.unrelated = await promo(`Unrelated ${S}`, { product: "NOPE" });
    // Another brand of the same organization: not shown on this brand's wiki.
    const otherBrand = await db.brand.create({ data: { organizationId: org.id, name: "Wiki other", slug: `wk-ob-${suffix}`, niche: "finance" } });
    ids.otherBrand = (await t.promo.create({ data: { organizationId: org.id, brandId: otherBrand.id, title: `Other brand ${S}`, publicationRefId: ids.ispyPub } })).id;
    // Captured by staff in another organization (as a console capture is): still this publication's promo; an old "Platform admins only" choice no longer hides it.
    const elsewhere = await db.organization.create({ data: { name: `Wiki elsewhere ${suffix}`, slug: `wk-else-${suffix}`, planId: plan.id, seatLimit: 5 } });
    const elsewhereBrand = await db.brand.create({ data: { organizationId: elsewhere.id, name: "Else", slug: `wk-else-${suffix}`, niche: "finance" } });
    ids.elsewhereOrg = elsewhere.id;
    const kept = (title: string, data: Record<string, unknown> = {}) =>
      tenantDb(elsewhere.id).promo.create({ data: { organizationId: elsewhere.id, brandId: elsewhereBrand.id, title, publicationRefId: ids.ispyPub, ownership: "external", ...data } }).then((p) => p.id);
    ids.elsewhere = await kept(`Elsewhere ${S}`);
    ids.platformOnly = await kept(`Platform only ${S}`, { visibility: "platform", visibilitySource: "staff" });
    // That organization's own promo linked to this publication: its own sharing settings decide, so not shown here.
    ids.elsewhereOwn = await kept(`Elsewhere own ${S}`, { ownership: "internal" });
  });

  afterAll(async () => {
    await rawPrisma().organization.deleteMany({ where: { id: { in: [ids.org, ids.elsewhereOrg] } } });
    await rawPrisma().plan.deleteMany({ where: { id: ids.plan } });
    await platformTx((tx) => tx.ispyPublisher.deleteMany({ where: { id: ids.publisher } }));
  });

  it("shows linked promos by id and unlinked promos by product text", async () => {
    const data = await wikiPublication(ids.org, ids.brand, CODE, { calendar: false, promos: true });
    expect(new Set(data?.promos.map((p) => p.id))).toEqual(new Set([ids.linked, ids.legacy, ids.elsewhere, ids.platformOnly]));
    // Its own promo opens the record; one kept elsewhere opens read-only.
    expect(data?.promos.find((p) => p.id === ids.linked)?.href).toBe(`/promo-studio/${ids.linked}`);
    expect(data?.promos.find((p) => p.id === ids.elsewhere)?.href).toBe(`/promo-studio/shared/${ids.elsewhere}`);
  });

  it("leaves out a promo whose registry publication is removed", async () => {
    await platformTx((tx) => tx.ispyPublication.update({ where: { id: ids.ispyPub }, data: { deletedAt: new Date() } }));
    const data = await wikiPublication(ids.org, ids.brand, CODE, { calendar: false, promos: true });
    expect(data?.promos.map((p) => p.id)).toEqual([ids.legacy]);
  });
});
