import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { platformTx, rawPrisma } from "@pubcommand/db";
import type { TrackedPrediction } from "./tracking";

/**
 * Promos → Promo Model: the org page's data. Counts and bands come only from the organization's own predictions,
 * backtests are counted apart and never judged, below 30 judged predictions it is "not enough". No revenue.
 * Creates its own organizations (no seed data).
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const { heldRules, loadOrgModel, summarizeOrgModel } = await import("./org-model");

const suffix = randomBytes(4).toString("hex");
const db = rawPrisma();
const ids = { plan: "", mine: "", other: "" };

function row(i: number, over: Partial<TrackedPrediction> = {}): TrackedPrediction {
  return {
    id: `p${i}`, codeKey: `C${i}`, creativeCode: `C-${i}`, product: "QZ", bucket: "front_end", scoredAt: new Date(Date.UTC(2026, 0, 1, 0, i)),
    mailMonth: null, scoreFinal: i, scoreCopy: i, scoreProductAvg: i, scoreH2h: i, percentile: 0.5, band: "middle", late: false,
    pullRank: null, pullMeasuredAt: null, isRerun: false, preMail: true, modelVersion: "v1", ...over,
  };
}

describe("summarizeOrgModel", () => {
  it("counts pre-mail and backtests apart and says not enough below 30", () => {
    const s = summarizeOrgModel([row(1, { pullRank: 0.8, band: "high" }), row(2, { preMail: false, pullRank: 0.1, band: "low" }), row(3)]);
    expect(s).toMatchObject({ preMail: 2, backtests: 1, withResults: 2, judged: 1, enough: false });
    expect(s.bands.find((b) => b.band === "high")).toEqual({ band: "high", avgPullRank: 0.8, n: 1 });
    expect(s.bands.find((b) => b.band === "low")).toEqual({ band: "low", avgPullRank: null, n: 0 });
  });

  it("averages pull rank per band once 30 pre-mail predictions have results, skipping late ones and re-runs", () => {
    const rows = Array.from({ length: 30 }, (_, i) => row(i, { band: i % 2 ? "high" : "low", pullRank: i % 2 ? 0.9 : 0.1 }));
    rows.push(row(100, { band: "high", pullRank: 0, late: true }), row(101, { band: "high", pullRank: 0, isRerun: true }));
    const s = summarizeOrgModel(rows);
    expect(s.enough).toBe(true);
    expect(s.judged).toBe(30);
    expect(s.bands.find((b) => b.band === "high")?.avgPullRank).toBeCloseTo(0.9);
    expect(s.bands.find((b) => b.band === "low")?.avgPullRank).toBeCloseTo(0.1);
    expect(JSON.stringify(s)).not.toMatch(/revenue|orders/i);
  });

  it("lists only rules that held", () => {
    const rules = heldRules().flatMap((group) => group.rules);
    expect(rules.length).toBeGreaterThan(0);
    expect(rules.every((rule) => rule.status === "held")).toBe(true);
  });
});

describe("loadOrgModel (database)", () => {
  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    const plan = await db.plan.create({ data: { key: `om-${suffix}`, name: "Org model test", seatLimit: 5, monthlyPriceCents: 0 } });
    const mine = await db.organization.create({ data: { name: `Mine ${suffix}`, slug: `om-mine-${suffix}`, planId: plan.id, seatLimit: 5 } });
    const other = await db.organization.create({ data: { name: `Other ${suffix}`, slug: `om-other-${suffix}`, planId: plan.id, seatLimit: 5 } });
    Object.assign(ids, { plan: plan.id, mine: mine.id, other: other.id });
    const base = { product: `QZ${suffix}`, bucket: "front_end", modelVersion: "v1", rubricVersions: {}, readerModels: {}, scoreFinal: 1, scoreCopy: 1, scoreProductAvg: 1, scoreH2h: 1, percentile: 0.5 };
    await platformTx(async (tx) => {
      await tx.promoPrediction.create({ data: { ...base, orgId: mine.id, codeKey: `OMA${suffix}`, copyHash: `a-${suffix}`, band: "high", parts: { context: "pre_mail" }, pullRank: 0.7, pullMeasuredAt: new Date() } });
      await tx.promoPrediction.create({ data: { ...base, orgId: mine.id, codeKey: `OMB${suffix}`, copyHash: `b-${suffix}`, band: "low", parts: { context: "backtest" } } });
      // Another organization's predictions never count.
      for (let i = 0; i < 3; i++) {
        await tx.promoPrediction.create({ data: { ...base, orgId: other.id, codeKey: `OMO${i}${suffix}`, copyHash: `o${i}-${suffix}`, band: "high", parts: { context: "pre_mail" }, pullRank: 0.1, pullMeasuredAt: new Date() } });
      }
    });
  });

  afterAll(async () => {
    await platformTx((tx) => tx.promoPrediction.deleteMany({ where: { orgId: { in: [ids.mine, ids.other] } } }));
    await db.organization.deleteMany({ where: { id: { in: [ids.mine, ids.other] } } });
    await db.plan.deleteMany({ where: { id: ids.plan } });
    await db.$disconnect();
  });

  it("reads only this organization's predictions", async () => {
    const mine = await loadOrgModel(ids.mine);
    expect(mine).toMatchObject({ preMail: 1, backtests: 1, withResults: 1, judged: 1, enough: false });
    expect(mine.bands.find((b) => b.band === "high")).toEqual({ band: "high", avgPullRank: 0.7, n: 1 });
    const other = await loadOrgModel(ids.other);
    expect(other).toMatchObject({ preMail: 3, backtests: 0, judged: 3 });
  });
});
