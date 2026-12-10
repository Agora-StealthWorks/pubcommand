import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { platformTx, rawPrisma, tenantDb } from "@pubcommand/db";

/**
 * The Promo Directory's data: Ours lists only this brand's live promos (never merged, deleted or another
 * organization's), Market lists external promos, rows carry the real-results tier and never money.
 * Creates its own organizations, brands and promos (no seed data).
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const { listDirectory, NO_FILTERS } = await import("./directory");

const suffix = randomBytes(4).toString("hex");
const tag = `Dir${suffix}`;
const db = rawPrisma();
const ids = { plan: "", mine: "", mineBrand: "", other: "", otherBrand: "", prediction: "" };
const promo = { live: "", merged: "", deleted: "", otherOrg: "", external: "", noCode: "" };
const code = `QZ${suffix.toUpperCase()}`;
const MONEY = /revenue|orders|price|sales|amount|score/i;

async function make(org: string, brand: string, data: Record<string, unknown>) {
  return (await tenantDb(org).promo.create({ data: { organizationId: org, brandId: brand, title: `${tag} promo`, sourceText: "Dear Reader.", ...data } })).id;
}

const query = (scope: "ours" | "market", organizationId = ids.mine, brandId = ids.mineBrand) =>
  listDirectory({ organizationId, brandId, scope, filters: { ...NO_FILTERS, q: tag }, sort: "mail_desc", page: 1 });

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
  const plan = await db.plan.create({ data: { key: `dir-${suffix}`, name: "Directory test", seatLimit: 5, monthlyPriceCents: 0 } });
  const mine = await db.organization.create({ data: { name: `Mine ${suffix}`, slug: `dir-mine-${suffix}`, planId: plan.id, seatLimit: 5 } });
  const other = await db.organization.create({ data: { name: `Other ${suffix}`, slug: `dir-other-${suffix}`, planId: plan.id, seatLimit: 5 } });
  const mineBrand = await db.brand.create({ data: { organizationId: mine.id, name: "Mine", slug: `dir-m-${suffix}`, niche: "finance" } });
  const otherBrand = await db.brand.create({ data: { organizationId: other.id, name: "Other", slug: `dir-o-${suffix}`, niche: "finance" } });
  Object.assign(ids, { plan: plan.id, mine: mine.id, mineBrand: mineBrand.id, other: other.id, otherBrand: otherBrand.id });

  promo.live = await make(mine.id, mineBrand.id, { title: `${tag} Live`, publisher: "Oxford", gurus: ["McCall"], promoCode: `${code}-1`, promoType: "Front-end VSL", pricePoint: 49, effectivenessScore: 8 });
  promo.noCode = await make(mine.id, mineBrand.id, { title: `${tag} Run only`, runStartDate: new Date("2025-02-10T00:00:00Z") });
  promo.merged = await make(mine.id, mineBrand.id, { title: `${tag} Merged`, mergedIntoId: promo.live });
  promo.deleted = await make(mine.id, mineBrand.id, { title: `${tag} Deleted`, deletedAt: new Date() });
  promo.otherOrg = await make(other.id, otherBrand.id, { title: `${tag} Other org` });
  promo.external = await make(other.id, otherBrand.id, { title: `${tag} Market`, ownership: "external", bucket: "back_end", mailMonth: new Date("2025-07-01T00:00:00Z"), pricePoint: 2000 });

  const prediction = await platformTx((tx) =>
    tx.promoPrediction.create({
      data: {
        orgId: mine.id, promoId: promo.live, product: "QZ", bucket: "front_end", copyHash: `h-${suffix}`, modelVersion: "v1", rubricVersions: {}, readerModels: {},
        scoreFinal: 1, scoreCopy: 1, scoreProductAvg: 1, scoreH2h: 1, percentile: 0.2, band: "low", parts: { context: "backtest" },
      },
    }),
  );
  ids.prediction = prediction.id;
  await tenantDb(mine.id).promo.updateMany({ where: { id: promo.live }, data: { currentPredictionId: prediction.id } });
  await platformTx(async (tx) => {
    // The current front-end pull counts; the frozen one and the back-end one do not.
    await tx.promoPull.create({ data: { codeKey: `${code}1`, creativeCode: `${code}-1`, bucket: "front_end", pull: 0.5, pullRank: 0.92, lists: 3, firstSale: new Date("2025-03-05"), mailMonth: new Date("2025-03-01"), windowEnd: new Date("2025-04-05"), kind: "current" } });
    await tx.promoPull.create({ data: { codeKey: `${code}1`, creativeCode: `${code}-1`, bucket: "front_end", pull: 0.1, pullRank: 0.05, lists: 3, firstSale: new Date("2025-03-05"), windowEnd: new Date("2025-04-05"), kind: "frozen30" } });
    await tx.promoPull.create({ data: { codeKey: `${code}1`, creativeCode: `${code}-1`, bucket: "back_end", pull: 0.1, pullRank: 0.2, lists: 3, firstSale: new Date("2025-03-05"), windowEnd: new Date("2025-04-05"), kind: "current" } });
    // Reporting's sales row (spelled with spaces): its mail date is the promo's Mail date.
    await tx.salesRecord.create({ data: { saleDate: new Date("2025-03-05"), creativeCode: `${code} - 1`, vendor: "List A", pubType: "FRONTEND", orders: 1, revenueCents: 4900n, mailDate: new Date("2025-03-01") } });
  });
});

afterAll(async () => {
  await platformTx(async (tx) => {
    await tx.promoPrediction.deleteMany({ where: { id: ids.prediction } });
    await tx.promoPull.deleteMany({ where: { codeKey: `${code}1` } });
    await tx.salesRecord.deleteMany({ where: { creativeCode: `${code} - 1` } });
  });
  await db.promo.updateMany({ where: { organizationId: { in: [ids.mine, ids.other] } }, data: { mergedIntoId: null } });
  await db.organization.deleteMany({ where: { id: { in: [ids.mine, ids.other] } } });
  await db.plan.deleteMany({ where: { id: ids.plan } });
});

describe("listDirectory", () => {
  it("Ours lists this brand's promos only, without merged or deleted ones, with tier, mail date and prediction", async () => {
    const result = await query("ours");
    // The market promo (captured by staff) is listed too, marked market; every launched promo of another organization
    // is listed too, marked shared (Stephen, 2026-12-10: only drafts are hidden).
    expect(result.rows.map((r) => r.id).sort()).toEqual([promo.live, promo.noCode, promo.external, promo.otherOrg].sort());
    expect(result.rows.find((r) => r.id === promo.external)!.scope).toBe("market");
    expect(result.rows.find((r) => r.id === promo.otherOrg)!.scope).toBe("shared");
    const live = result.rows.find((r) => r.id === promo.live)!;
    expect(live).toMatchObject({
      publisher: "Oxford", gurus: ["McCall"], publication: "QZ" + suffix.toUpperCase().slice(0, 1), creativeCode: `${code}-1`, bucket: "front_end",
      tier: "top10", prediction: { band: "low", backtest: true }, mailDate: { value: "2025-03", source: "reporting" },
    });
    expect(result.rows.find((r) => r.id === promo.noCode)!.mailDate).toEqual({ value: "2025-02-10", source: "run_start" });
    // Newest mail date first: the March 2025 mail month before the February run date.
    expect(result.rows.filter((r) => r.id !== promo.external && r.id !== promo.otherOrg)[0]!.id).toBe(promo.live);
  });

  it("the other organization sees its own promos and every launched promo of ours, never a merged or deleted one", async () => {
    const result = await query("ours", ids.other, ids.otherBrand);
    expect(result.rows.map((r) => r.id).sort()).toEqual([promo.otherOrg, promo.external, promo.live, promo.noCode].sort());
    expect(result.rows.find((r) => r.id === promo.live)!.scope).toBe("shared");
  });

  it("Market lists external promos and no row carries money", async () => {
    const result = await query("market");
    expect(result.rows.map((r) => r.id)).toEqual([promo.external]);
    expect(result.rows[0]).toMatchObject({ scope: "market", bucket: "back_end", mailDate: { value: "2025-07", source: "promo" }, tier: null });
    for (const r of [...result.rows, ...(await query("ours")).rows]) {
      expect(Object.keys(r).filter((k) => MONEY.test(k))).toEqual([]);
      expect(JSON.stringify(r)).not.toMatch(/2000|"49"/);
    }
  });
});
