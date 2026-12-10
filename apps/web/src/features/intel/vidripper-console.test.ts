import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { platformTx, rawPrisma, tenantDb } from "@pubcommand/db";

/**
 * VidRipper and Reporting links to the one promo record:
 * - a video's stats come from Reporting's sales, matched on the creative code with spaces and dashes ignored
 *   ("IMCBLACK26-1" finds "IMCBLACK26 - 1"), money only for the organization's own publications;
 * - Reporting's creative codes resolve to their promo (promo_codes) in one read, with where the viewer opens it;
 * - the admin console's list reads every live organization's original videos (copies and deleted organizations left out),
 *   and opens another organization's video where it lives; an organization reads only its own brand's videos.
 * Creates its own organizations, registry rows, sales rows, promos and videos (no seed data), and removes them.
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const { listVideos, loadVideo, videoHome, videoOrganizationOptions, readVideoFilters } = await import("./video-data");
const { promosForCreativeCodes } = await import("../reporting/promo-links");
const { clearRegistryCache } = await import("../promo-model/registry-links");

const suffix = randomBytes(4).toString("hex");
const db = rawPrisma();
const ITEM = `VR${suffix.toUpperCase().slice(0, 4)}`;
const SALES_CODE = `VRC${suffix.toUpperCase()} - 1`;
const VIDEO_CODE = `VRC${suffix.toUpperCase()}-1`;
const ids = { plan: "", a: "", aBrand: "", aBrand2: "", b: "", bBrand: "", gone: "", goneBrand: "", publisher: "", publication: "", promoA: "", promoB: "", videoA: "", videoA2: "", videoB: "", copy: "", goneVideo: "" };
const NO_FILTERS = readVideoFilters({});

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
  const plan = await db.plan.create({ data: { key: `vrc-${suffix}`, name: "VidRipper console test", seatLimit: 5, monthlyPriceCents: 0 } });
  const a = await db.organization.create({ data: { name: `Banyan ${suffix}`, slug: `vrc-a-${suffix}`, planId: plan.id, seatLimit: 5 } });
  const b = await db.organization.create({ data: { name: `Other ${suffix}`, slug: `vrc-b-${suffix}`, planId: plan.id, seatLimit: 5 } });
  const gone = await db.organization.create({ data: { name: `Gone ${suffix}`, slug: `vrc-gone-${suffix}`, planId: plan.id, seatLimit: 5 } });
  const brand = (organizationId: string, name: string) => db.brand.create({ data: { organizationId, name, slug: `vrc-${name.toLowerCase().replace(/\W/g, "")}-${suffix}`, niche: "finance" } });
  const [aBrand, aBrand2, bBrand, goneBrand] = await Promise.all([brand(a.id, "Banyan Brand"), brand(a.id, "Grey Swan"), brand(b.id, "Other Brand"), brand(gone.id, "Gone Brand")]);
  Object.assign(ids, { plan: plan.id, a: a.id, aBrand: aBrand.id, aBrand2: aBrand2.id, b: b.id, bBrand: bBrand.id, gone: gone.id, goneBrand: goneBrand.id });

  await platformTx(async (tx) => {
    const publisher = await tx.ispyPublisher.create({ data: { name: `Banyan Publishing ${suffix}`, type: "INTERNAL", linkedOrganizationId: a.id } });
    const publication = await tx.ispyPublication.create({ data: { publisherId: publisher.id, name: `Microcap ${suffix}`, code: ITEM, funnel: "front_end" } });
    Object.assign(ids, { publisher: publisher.id, publication: publication.id });
    await tx.salesRecord.createMany({
      data: [
        { saleDate: new Date("2026-11-30T00:00:00Z"), affiliate: "Banyan", itemCode: ITEM, itemName: ITEM, creativeCode: SALES_CODE, vendor: "List A", pubType: "Front-End", orders: 10, revenueCents: BigInt(1995750) },
        { saleDate: new Date("2026-11-30T00:00:00Z"), affiliate: "Banyan", itemCode: ITEM, itemName: ITEM, creativeCode: SALES_CODE, vendor: "List B", pubType: "Front-End", orders: 3, revenueCents: BigInt(798000) },
      ],
    });
  });
  clearRegistryCache();

  // Promos: one in organization A for the sales code (as Reporting writes it), one in B for another code.
  const promo = async (organizationId: string, brandId: string, code: string) => {
    const id = (await tenantDb(organizationId).promo.create({ data: { organizationId, brandId, title: `Promo ${code}`, sourceText: "Dear Reader", promoCode: code } })).id;
    await tenantDb(organizationId).promoCode.create({ data: { organizationId, promoId: id, kind: "creative", code, codeKey: code.toUpperCase().replace(/[^A-Z0-9]/g, "") } });
    return id;
  };
  ids.promoA = await promo(a.id, aBrand.id, VIDEO_CODE);
  ids.promoB = await promo(b.id, bBrand.id, `OTH${suffix.toUpperCase()}`);

  const video = (organizationId: string, brandId: string, extra: Record<string, unknown> = {}) =>
    tenantDb(organizationId).intelVideo.create({ data: { organizationId, brandId, url: `https://example.com/${suffix}/${randomBytes(3).toString("hex")}`, status: "DONE", ...extra }, select: { id: true } });
  ids.videoA = (await video(a.id, aBrand.id, { creativeCode: VIDEO_CODE, title: `Banyan video ${suffix}` })).id;
  ids.videoA2 = (await video(a.id, aBrand2.id, { title: `Grey Swan video ${suffix}` })).id;
  ids.videoB = (await video(b.id, bBrand.id, { title: `Other video ${suffix}` })).id;
  // An old console-style copy of A's video in B (copiedFromId): the list shows the original only.
  ids.copy = (await video(b.id, bBrand.id, { title: `Copy ${suffix}`, copiedFromId: ids.videoA })).id;
  ids.goneVideo = (await video(gone.id, goneBrand.id, { title: `Gone video ${suffix}` })).id;
  await db.organization.update({ where: { id: gone.id }, data: { deletedAt: new Date() } });
});

afterAll(async () => {
  await platformTx(async (tx) => {
    await tx.salesRecord.deleteMany({ where: { itemCode: ITEM } });
    await tx.ispyPublication.deleteMany({ where: { id: ids.publication } });
    await tx.ispyPublisher.deleteMany({ where: { id: ids.publisher } });
  });
  clearRegistryCache();
  await db.organization.deleteMany({ where: { id: { in: [ids.a, ids.b, ids.gone] } } });
  await db.plan.deleteMany({ where: { id: ids.plan } });
});

describe("a video's stats", () => {
  it("come from Reporting's sales, matched ignoring spaces and dashes, with the owner's money", async () => {
    const video = await loadVideo(ids.a, ids.aBrand, ids.videoA);
    expect(video?.stats).toEqual([]);
    expect(video?.reporting).toMatchObject({ codes: [SALES_CODE], lists: 2, money: { orders: 13, revenue: 27937.5 } });
  });

  it("show no money to an organization that does not own the publication", async () => {
    await tenantDb(ids.b).intelVideo.updateMany({ where: { id: ids.videoB }, data: { creativeCode: VIDEO_CODE } });
    const video = await loadVideo(ids.b, ids.bBrand, ids.videoB);
    expect(video?.reporting?.lists).toBe(2);
    expect(video?.reporting?.money).toBeNull();
  });
});

describe("Reporting's creative codes → promo records", () => {
  it("resolve every code of a page in one read, ignoring spaces and dashes", async () => {
    const links = await promosForCreativeCodes([SALES_CODE, `OTH${suffix.toUpperCase()}`, "NOPE-0"], { organizationId: null });
    expect(links.get(VIDEO_CODE.replace(/[^A-Z0-9]/g, ""))).toEqual({ promoId: ids.promoA, title: `Promo ${VIDEO_CODE}`, href: `/promo-studio/${ids.promoA}` });
    expect(links.get(`OTH${suffix.toUpperCase()}`)?.promoId).toBe(ids.promoB);
    expect(links.size).toBe(2);
  });

  it("show other organizations' shared promos on their shared page and leave out deleted promos", async () => {
    // Every launched promo the viewer can open (Stephen, 2026-12-10): B's own opens the record, A's the shared page.
    const scoped = await promosForCreativeCodes([SALES_CODE, `OTH${suffix.toUpperCase()}`], { organizationId: ids.b });
    expect([...scoped.values()].map((link) => link.href).sort()).toEqual([`/promo-studio/${ids.promoB}`, `/promo-studio/shared/${ids.promoA}`].sort());
    await tenantDb(ids.b).promo.updateMany({ where: { id: ids.promoB }, data: { deletedAt: new Date() } });
    expect((await promosForCreativeCodes([`OTH${suffix.toUpperCase()}`], { organizationId: null })).size).toBe(0);
  });
});

describe("the console's VidRipper list", () => {
  it("lists every live organization's original videos with their organization and brand", async () => {
    const rows = (await listVideos({ kind: "everywhere", organizationId: null }, { ...NO_FILTERS, q: suffix })).filter((row) => row.url.includes(suffix));
    const ours = rows.map((row) => row.id).sort();
    expect(ours).toEqual([ids.videoA, ids.videoA2, ids.videoB].sort());
    expect(rows.find((row) => row.id === ids.videoA)?.where).toEqual({ organization: `Banyan ${suffix}`, brand: "Banyan Brand" });
  });

  it("filters by organization, and offers only live organizations with videos", async () => {
    const rows = await listVideos({ kind: "everywhere", organizationId: ids.a }, { ...NO_FILTERS, q: suffix });
    expect(rows.map((row) => row.id).sort()).toEqual([ids.videoA, ids.videoA2].sort());
    expect(await listVideos({ kind: "everywhere", organizationId: ids.gone }, NO_FILTERS)).toEqual([]);
    const options = (await videoOrganizationOptions()).map((org) => org.id);
    expect(options).toEqual(expect.arrayContaining([ids.a, ids.b]));
    expect(options).not.toContain(ids.gone);
  });

  it("keeps an organization's list to its own brand", async () => {
    const rows = await listVideos({ kind: "org", organizationId: ids.a, brandId: ids.aBrand }, NO_FILTERS);
    expect(rows.map((row) => row.id)).toEqual([ids.videoA]);
    expect(rows[0]?.where).toBeNull();
  });
});

describe("opening a video", () => {
  const scopeA = () => ({ organizationId: ids.a, brand: { id: ids.aBrand, name: "Banyan Brand" } });
  const scopeB = () => ({ organizationId: ids.b, brand: { id: ids.bBrand, name: "Other Brand" } });

  it("the console opens another organization's video where it lives, read-only", async () => {
    const home = await videoHome(scopeB(), true, ids.videoA);
    expect(home).toMatchObject({ organizationId: ids.a, brandId: ids.aBrand, own: false, organizationName: `Banyan ${suffix}`, brandName: "Banyan Brand" });
  });

  it("the console does not open a deleted organization's video", async () => {
    expect(await videoHome(scopeA(), true, ids.goneVideo)).toBeNull();
  });

  it("an organization never reaches another organization's video", async () => {
    const home = await videoHome(scopeB(), false, ids.videoA);
    expect(home).toMatchObject({ organizationId: ids.b, own: true });
    expect(await loadVideo(home!.organizationId, home!.brandId, ids.videoA)).toBeNull();
  });
});
