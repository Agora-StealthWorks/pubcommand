import { describe, expect, it } from "vitest";
import { loadModelArtifact } from "../artifacts";
import { fiveCutBacktest, linearRegression, productAverage, randomForest, ridgeCV } from "./fit";
import { buildPlaygroundSet, findTestbedDir } from "./sample";
import { backtestRows, loadStoredTraits, trainingPullRanks, type ScoreablePromo } from "./score";

describe("the fit, ported from tools/promo-model/common.py", () => {
  it("ridge recovers a linear relation and picks a small penalty when the signal is clean", () => {
    const X = Array.from({ length: 40 }, (_, i) => [i, (i * 7) % 11]);
    const y = X.map(([a, b]) => 2 * a! - b! + 3);
    const m = ridgeCV(X, y);
    expect(m.alpha).toBe(1);
    const [p] = m.predict([[10, 3]]);
    expect(p).toBeCloseTo(20, 0);
  });

  it("least squares and the shrunk product average", () => {
    const lr = linearRegression([[1, 0], [2, 1], [3, 0], [4, 1]], [3, 6, 7, 10]);
    expect(lr.predict([[5, 0]])[0]).toBeCloseTo(11, 6);
    // product A: 0.9 and 0.7 → (1.6 + 3 × 0.5) / 5; overall mean of train = 0.5
    expect(productAverage([0.9, 0.7, 0.1, 0.3], ["A", "A", "B", "B"], ["A", "C"])).toEqual([expect.closeTo(0.62, 6), expect.closeTo(0.5, 6)]);
  });

  it("a forest is deterministic for a seed and follows a step", () => {
    const X = Array.from({ length: 60 }, (_, i) => [i % 2, i / 60]);
    const y = X.map(([a]) => (a ? 1 : 0));
    const f1 = randomForest(X, y, { trees: 50, seed: 3 }).predict([[1, 0.5], [0, 0.5]]);
    const f2 = randomForest(X, y, { trees: 50, seed: 3 }).predict([[1, 0.5], [0, 0.5]]);
    expect(f1).toEqual(f2);
    expect(f1[0]!).toBeGreaterThan(0.8);
    expect(f1[1]!).toBeLessThan(0.2);
  });
});

const dir = findTestbedDir();

describe.skipIf(!dir)("five-period test on the testbed's stored readings matches reproduce.py", () => {
  it("final +0.618 (±0.01), copy +0.538, product average +0.479", { timeout: 300_000 }, async () => {
    const [set, art, pulls] = await Promise.all([buildPlaygroundSet(dir, { production: false }), loadModelArtifact("v1"), trainingPullRanks()]);
    expect(set.promos).toHaveLength(158);
    const traits = loadStoredTraits(dir!);
    const promos: ScoreablePromo[] = set.promos.map((p) => ({ key: p.key, product: p.product, backEnd: p.bucket === "be", month: p.month, pullRank: pulls.get(p.key)!, traits: traits.get(p.key)! }));
    const groupOf = new Map<string, string[]>();
    for (const g of set.groups) for (const m of g.members) groupOf.set(m, g.ranking);
    const sets = set.promos.map((p) => ({ ...p.base, h2h: groupOf.has(p.key) ? [groupOf.get(p.key)!] : [] }));
    const result = fiveCutBacktest(backtestRows(promos, sets, art), art.weights);
    expect(result.testSizes).toEqual([87, 69, 58, 47, 33]);
    // Python (reproduce.py, scikit-learn): final +0.618, fe +0.56, be +0.44; copy +0.538; product average +0.479.
    // This port (Dec 2026): final +0.610, fe +0.546, be +0.426; copy +0.538; product average +0.479 (forests differ by seed only).
    expect(result.parts.final.mean!).toBeCloseTo(0.618, 1);
    expect(Math.abs(result.parts.final.mean! - 0.618)).toBeLessThanOrEqual(0.01);
    expect(Math.abs(result.parts.copy.mean! - 0.538)).toBeLessThanOrEqual(0.02);
    expect(result.parts.productAverage.mean!).toBeCloseTo(0.479, 3);
    expect(Math.abs(result.parts.final.fe! - 0.56)).toBeLessThanOrEqual(0.02);
    expect(Math.abs(result.parts.final.be! - 0.44)).toBeLessThanOrEqual(0.02);
  });
});
