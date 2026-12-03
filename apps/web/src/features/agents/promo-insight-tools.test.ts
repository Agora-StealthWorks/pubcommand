import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { platformTx, rawPrisma } from "@pubcommand/db";
import type { AgentContext } from "./context";
import { INSIGHT_TOOLS } from "./insight-tools";

/**
 * The Promo Analyzer insight tools on Promo Model v1 data, against the local database: predicted band and same-list
 * results tier instead of the retired 1-10 score, merged duplicates left out, no Reporting money.
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const suffix = randomBytes(4).toString("hex");
const CODE = `Q${suffix.toUpperCase()}`;
const db = rawPrisma();
const ids = { org: "", plan: "", brand: "", top: "", predicted: "", merged: "", low: "" };
const tool = (name: string) => INSIGHT_TOOLS.find((t) => t.name === name)!;
const platform = { scope: "platform", level: "platform_viewer", effects: ["read"], allowAdminActions: false, brands: [], organization: { id: "o", slug: "pubcommand-console", name: "Console" }, agent: { id: "brainchat", name: "BrainChat", platform: "brainchat", userId: "u", ownerUserId: "u" } } as unknown as AgentContext;
const run = async (name: string, args: Record<string, unknown> = {}) => (await tool(name).run(platform, { organization: `pi-${suffix}`, ...args })).data as Record<string, unknown>;

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
  const plan = await db.plan.create({ data: { key: `pi-${suffix}`, name: "Promo insight tools test", seatLimit: 5, monthlyPriceCents: 0 } });
  const org = await db.organization.create({ data: { name: `PI ${suffix}`, slug: `pi-${suffix}`, planId: plan.id, seatLimit: 5 } });
  const brand = await db.brand.create({ data: { organizationId: org.id, name: "Test Trader", slug: `pi-${suffix}`, niche: "finance" } });
  const promo = (title: string, code: string, extra: Record<string, unknown> = {}) =>
    db.promo.create({ data: { organizationId: org.id, brandId: brand.id, title, sourceText: "copy", promoCode: code, bucket: "front_end", ...extra } });
  const top = await promo("Top promo", `${CODE}-1`, { mailMonth: new Date("2025-03-01") });
  const predicted = await promo("Predicted promo", `${CODE}-2`, { effectivenessScore: 8.5, isBestPerformer: true });
  const low = await promo("Low promo", `${CODE}-3`);
  const merged = await promo("Merged duplicate", `${CODE}-4`, { mergedIntoId: top.id });
  for (const [p, code] of [[top, "1"], [predicted, "2"], [low, "3"], [merged, "4"]] as const) {
    await db.promoCode.create({ data: { organizationId: org.id, promoId: p.id, kind: "creative", code: `${CODE}-${code}`, codeKey: `${CODE}${code}` } });
  }
  const pred = await platformTx((tx) =>
    tx.promoPrediction.create({
      data: {
        orgId: org.id, promoId: predicted.id, product: "TPU", bucket: "front_end", copyHash: `h-${suffix}`, modelVersion: "v1", rubricVersions: {}, readerModels: {},
        scoreFinal: 0.8, scoreCopy: 0.8, scoreProductAvg: 0.5, scoreH2h: 0.5, percentile: 0.81, band: "high", parts: { mode: "copy_only", copy: { percentile: 0.81 }, context: "pre_mail" },
      },
    }),
  );
  await db.promo.update({ where: { id: predicted.id }, data: { currentPredictionId: pred.id } });
  await platformTx(async (tx) => {
    const pull = (key: string, rank: number) =>
      tx.promoPull.create({ data: { codeKey: key, creativeCode: key, bucket: "front_end", pull: rank, pullRank: rank, lists: 4, firstSale: new Date("2025-03-05"), windowEnd: new Date("2025-04-05"), kind: "current" } });
    await pull(`${CODE}1`, 0.95);
    await pull(`${CODE}3`, 0.2);
    await pull(`${CODE}4`, 0.99);
  });
  await db.promoPerformance.create({ data: { organizationId: org.id, brandId: brand.id, codeKey: `${CODE}1`, promoCode: `${CODE}-1`, promoId: top.id, sheetType: "front-end", sent: 1000, orders: 12, revenue: 600, percentile: 0.9, tier: "top10" } });
  Object.assign(ids, { org: org.id, plan: plan.id, brand: brand.id, top: top.id, predicted: predicted.id, merged: merged.id, low: low.id });
});

afterAll(async () => {
  await platformTx(async (tx) => {
    await tx.promoPrediction.deleteMany({ where: { orgId: ids.org } });
    await tx.promoPull.deleteMany({ where: { codeKey: { startsWith: CODE } } });
  });
  await db.organization.deleteMany({ where: { id: ids.org } });
  await db.plan.deleteMany({ where: { id: ids.plan } });
});

describe("promo_search", () => {
  it("returns the predicted band and results tier, legacy fields only when present, never merged promos", async () => {
    const data = await run("promo_search");
    const promos = data.promos as Record<string, unknown>[];
    expect(promos.map((p) => p.id).sort()).toEqual([ids.top, ids.predicted, ids.low].sort());
    const byId = new Map(promos.map((p) => [p.id, p]));
    expect(byId.get(ids.top)).toMatchObject({ results_tier: "Top 10%", predicted: null, mail_month: "2025-03" });
    expect(byId.get(ids.top)).not.toHaveProperty("legacy_score");
    expect(byId.get(ids.top)).not.toHaveProperty("score");
    expect(byId.get(ids.predicted)).toMatchObject({ results_tier: null, predicted: { band: "high", percentile: 81, context: "pre_mail" }, legacy_score: 8.5, legacy_best_performer: true });
    expect(byId.get(ids.low)).toMatchObject({ results_tier: "Lower" });
    expect(JSON.stringify(data)).not.toMatch(/revenue|orders/i);
  });
});

describe("promo_get", () => {
  it("returns prediction, same-list results and IRIS rows, and points a merged promo to its survivor", async () => {
    const data = await run("promo_get", { promo_id: ids.top });
    expect(data).toMatchObject({ id: ids.top, results: { same_list_pull_rank: 95, tier: "Top 10%", lists: 4, measured: "2025-04-05" }, prediction: null });
    expect(data).not.toHaveProperty("legacy_review");
    expect(data.iris_results).toMatchObject([{ code: `${CODE}-1`, tier: "Top 10%" }]);
    const p = await run("promo_get", { promo_id: ids.predicted });
    expect(p).toMatchObject({ results: null, prediction: { band: "high", percentile: 81, context: "pre_mail", model_version: "v1" } });
    await expect(run("promo_get", { promo_id: ids.merged })).rejects.toThrow(ids.top);
  });
});

describe("promo_results", () => {
  it("lists same-list results best first (no merged promos, no money), IRIS rows on request", async () => {
    const data = await run("promo_results");
    expect((data.results as { promo_id: string }[]).map((r) => r.promo_id)).toEqual([ids.top, ids.low]);
    expect(data.results).toMatchObject([{ pull_rank: 95, tier: "Top 10%", code: `${CODE}-1` }, { pull_rank: 20, tier: "Lower" }]);
    expect(data).not.toHaveProperty("iris_results");
    expect(JSON.stringify(data)).not.toMatch(/revenue|orders/i);
    const both = await run("promo_results", { source: "both" });
    expect(both.iris_results).toMatchObject([{ promo_id: ids.top, revenue: 600 }]);
    const iris = await run("promo_results", { source: "iris" });
    expect(iris).not.toHaveProperty("results");
  });
});

describe("promo_best_performers", () => {
  it("ranks measured Top 10%/Upper first, then predicted High, with stars only as a legacy list", async () => {
    const data = await run("promo_best_performers");
    expect(data.promos).toMatchObject([
      { id: ids.top, basis: "results", results_tier: "Top 10%" },
      { id: ids.predicted, basis: "predicted", predicted: { band: "high" } },
    ]);
    expect(data.legacy_starred).toMatchObject([{ id: ids.predicted }]);
    expect(JSON.stringify(data.promos)).not.toMatch(/score/);
  });
});
