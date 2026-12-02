import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { platformTx, rawPrisma, tenantDb } from "@pubcommand/db";

/**
 * The market promo library: external promos every organization may read. Creates its own organizations, brands and
 * promos (no seed data), and checks that internal, merged and deleted promos never show, and that the publisher and
 * gurus shown are the registry records' names (the old text only when the promo has no link).
 * Also checks that the organization's own promo lists leave merged promos out.
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const { loadMarketPromoView } = await import("./market");
const { clearRegistryCache } = await import("./registry-links");
const { listPromos } = await import("../promos/data");
const { brandPromoData } = await import("../promos/insights");

const suffix = randomBytes(4).toString("hex");
const tag = `Mkt${suffix}`;
const db = rawPrisma();
const ids = { plan: "", owner: "", ownerBrand: "", reader: "", readerBrand: "", predictionId: "", publisher: "", guru: "" };
const promo = { external: "", internal: "", merged: "", deleted: "", winner: "", mergedOwn: "", linked: "" };
const code = `ZZ${suffix.toUpperCase()}-1`;

async function make(org: string, brand: string, data: Record<string, unknown>) {
  return (await tenantDb(org).promo.create({ data: { organizationId: org, brandId: brand, title: `${tag} promo`, sourceText: "Dear Reader, copy.", ...data } })).id;
}

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
  const plan = await db.plan.create({ data: { key: `mkt-${suffix}`, name: "Market test", seatLimit: 5, monthlyPriceCents: 0 } });
  const owner = await db.organization.create({ data: { name: `Console ${suffix}`, slug: `mkt-own-${suffix}`, planId: plan.id, seatLimit: 5 } });
  const reader = await db.organization.create({ data: { name: `Reader ${suffix}`, slug: `mkt-read-${suffix}`, planId: plan.id, seatLimit: 5 } });
  const ownerBrand = await db.brand.create({ data: { organizationId: owner.id, name: "Market", slug: `mkt-${suffix}`, niche: "finance" } });
  const readerBrand = await db.brand.create({ data: { organizationId: reader.id, name: "Reader", slug: `mkt-r-${suffix}`, niche: "finance" } });
  Object.assign(ids, { plan: plan.id, owner: owner.id, ownerBrand: ownerBrand.id, reader: reader.id, readerBrand: readerBrand.id });

  promo.external = await make(owner.id, ownerBrand.id, {
    title: `${tag} Project AI Clone`, publisher: "Paradigm", gurus: ["Altucher"], ownership: "external", promoType: "Backend VSL", promoCode: code,
    mailMonth: new Date("2026-11-01T00:00:00Z"), pricePoint: 2000, effectivenessScore: 7,
  });
  promo.internal = await make(owner.id, ownerBrand.id, { title: `${tag} Internal`, ownership: "internal" });
  promo.merged = await make(owner.id, ownerBrand.id, { title: `${tag} Merged`, ownership: "external", mergedIntoId: promo.external });
  promo.deleted = await make(owner.id, ownerBrand.id, { title: `${tag} Deleted`, ownership: "external", deletedAt: new Date() });
  promo.winner = await make(reader.id, readerBrand.id, { title: `${tag} Our winner` });
  promo.mergedOwn = await make(reader.id, readerBrand.id, { title: `${tag} Our duplicate`, mergedIntoId: promo.winner });

  // A market promo linked to the registry: its old text is stale and must not be shown.
  await platformTx(async (tx) => {
    ids.publisher = (await tx.ispyPublisher.create({ data: { name: `Registry House ${suffix}`, type: "COMPETITOR" } })).id;
    ids.guru = (await tx.ispyGuru.create({ data: { name: `Registry Guru ${suffix}`, publisherId: ids.publisher } })).id;
  });
  promo.linked = await make(owner.id, ownerBrand.id, { title: `${tag} Linked`, publisher: "Old Text House", gurus: ["Old Text Guru"], ownership: "external", publisherRefId: ids.publisher });
  await tenantDb(owner.id).promoGuru.create({ data: { organizationId: owner.id, promoId: promo.linked, guruId: ids.guru } });
  clearRegistryCache();

  const prediction = await platformTx((tx) =>
    tx.promoPrediction.create({
      data: {
        orgId: owner.id, promoId: promo.external, product: "ZZ", bucket: "back_end", copyHash: `h-${suffix}`, modelVersion: "v1", rubricVersions: {}, readerModels: {},
        scoreFinal: 1, scoreCopy: 1, scoreProductAvg: 1, scoreH2h: 1, percentile: 0.81, band: "high", parts: {},
      },
    }),
  );
  ids.predictionId = prediction.id;
  await tenantDb(owner.id).promo.updateMany({ where: { id: promo.external }, data: { currentPredictionId: prediction.id } });
  await platformTx((tx) =>
    tx.promoPull.create({
      data: { codeKey: code.replace("-", ""), creativeCode: code, bucket: "back_end", pull: 0.4, pullRank: 0.57, lists: 3, firstSale: new Date("2026-11-03"), windowEnd: new Date("2026-12-03"), kind: "frozen30" },
    }),
  );
});

afterAll(async () => {
  await platformTx(async (tx) => {
    await tx.ispyGuru.deleteMany({ where: { id: ids.guru } });
    await tx.ispyPublisher.deleteMany({ where: { id: ids.publisher } });
    await tx.promoPrediction.deleteMany({ where: { id: ids.predictionId } });
    await tx.promoPull.deleteMany({ where: { creativeCode: code } });
  });
  await db.promo.updateMany({ where: { organizationId: { in: [ids.owner, ids.reader] } }, data: { mergedIntoId: null } });
  await db.organization.deleteMany({ where: { id: { in: [ids.owner, ids.reader] } } });
  await db.plan.deleteMany({ where: { id: ids.plan } });
});

describe("loadMarketPromoView", () => {
  it("loads an external promo read-only and refuses internal, merged and deleted ones", async () => {
    const market = await loadMarketPromoView(promo.external, null, { viewerOrgId: ids.reader });
    expect(market).toMatchObject({ title: `${tag} Project AI Clone`, publisher: "Paradigm", gurus: ["Altucher"] });
    expect(market!.view).toMatchObject({ promoId: promo.external, bucket: "back_end", canScore: false });
    expect(market!.view.prediction).toMatchObject({ band: "high" });
    // Linked: the registry names, never the old text.
    expect(await loadMarketPromoView(promo.linked, null, { viewerOrgId: ids.reader })).toMatchObject({ publisher: `Registry House ${suffix}`, gurus: [`Registry Guru ${suffix}`] });
    for (const id of [promo.internal, promo.merged, promo.deleted, promo.winner, "not-a-uuid"]) expect(await loadMarketPromoView(id, null, { viewerOrgId: ids.reader })).toBeNull();
  });
});

describe("organization lists leave merged promos out", () => {
  it("listPromos and brandPromoData skip a promo merged into another", async () => {
    const listed = (await listPromos(ids.reader, ids.readerBrand, tag)).map((p) => p.id);
    expect(listed).toEqual([promo.winner]);
    const { promos } = await brandPromoData(ids.reader, ids.readerBrand);
    expect(promos.map((p) => p.id)).toEqual([promo.winner]);
  });
});

describe("loadMarketPromoView without a viewer", () => {
  it("returns nothing for an organization view that does not say who is looking", async () => {
    expect(await loadMarketPromoView("00000000-0000-4000-8000-000000000000")).toBeNull();
  });
});
