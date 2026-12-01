import { describe, expect, it } from "vitest";
import artifactJson from "./artifacts/v1.json";
import artifactV11Json from "./artifacts/v1.1.json";
import fixture from "./fixtures/score-parity.json";
import fixtureV11 from "./fixtures/score-parity-v1.1.json";
import { averageRuns, percentile, scorePromo } from "./score";
import type { PartName, PromoModelArtifact, ScoreInput } from "./score";

const artifact = artifactJson as unknown as PromoModelArtifact;
type Case = {
  n: number;
  input: ScoreInput;
  expected: { raw: Record<PartName, number>; hc: number; percentiles: Record<PartName, number>; copy: number; final: number; finalPercentile: number };
};
const cases = (fixture as unknown as { cases: Case[] }).cases;

/** v1 (stored testbed readings) and v1.1 (the same model refitted on the production API reader's answers). */
const VERSIONS = [
  { version: "v1", artifact, cases },
  { version: "v1.1", artifact: artifactV11Json as unknown as PromoModelArtifact, cases: (fixtureV11 as unknown as { cases: Case[] }).cases },
] as const;

describe.each(VERSIONS)("scorePromo parity with the Python model $version (fitted on all 158)", ({ version, artifact, cases }) => {
  it("is the version it says", () => {
    expect(artifact.version).toBe(version);
  });

  it("has 20 cases across both buckets", () => {
    expect(cases.length).toBe(20);
    expect(new Set(cases.map((c) => c.input.bucket))).toEqual(new Set(["fe", "be"]));
  });

  it.each(cases.map((c) => [c.n, c] as const))("promo %i: every sub-model matches", (_n, c) => {
    const got = scorePromo(c.input, artifact);
    for (const part of Object.keys(c.expected.raw) as PartName[]) {
      expect(Math.abs(got.raw[part] - c.expected.raw[part]), part).toBeLessThan(1e-4);
      expect(got.percentiles[part], part).toBeCloseTo(c.expected.percentiles[part], 9);
    }
    expect(got.hc).toBeCloseTo(c.expected.hc, 12);
    expect(got.copy).toBeCloseTo(c.expected.copy, 9);
    expect(got.imputed).toEqual([]);
    if (got.mode === "full") {
      expect(got.final).toBeCloseTo(c.expected.final, 9);
      expect(got.finalPercentile).toBeCloseTo(c.expected.finalPercentile, 9);
    } else {
      expect(got.productCount).toBeLessThan(artifact.copyOnlyBelowProductCount);
      expect(got.final).toBeCloseTo(c.expected.copy, 9);
    }
  });
});

describe("scorePromo fallbacks", () => {
  const base = cases.find((c) => c.input.h2h)!.input;

  it("uses copy only for a product with no past promos", () => {
    const got = scorePromo({ ...base, product: "ZZZ", h2h: null }, artifact);
    expect(got.mode).toBe("copy_only");
    expect(got.productCount).toBe(0);
    expect(got.raw.productAverage).toBeCloseTo(artifact.productAverage.overallMean, 9);
    expect(got.final).toBe(got.copy);
    expect(["low", "middle", "high"]).toContain(got.band);
  });

  it("sets hc to 0 without a head-to-head ranking, and counts extra past promos", () => {
    const got = scorePromo({ ...base, h2h: null }, artifact);
    expect(got.hc).toBe(0);
    const more = scorePromo({ ...base, extraPastPromos: [{ product: base.product, pullRank: 1 }, { product: "OTHER", pullRank: 0 }] }, artifact);
    expect(more.productCount).toBe(scorePromo(base, artifact).productCount + 1);
    expect(more.raw.productAverage).toBeGreaterThan(scorePromo(base, artifact).raw.productAverage);
  });

  it("imputes timeliness answers when there is no mail month, and missing answers from training values", () => {
    const got = scorePromo({ ...base, hasMailMonth: false }, artifact);
    expect(got.imputed).toEqual([]);
    const means = artifact.parts.b.timelinessMeans;
    const neutral = scorePromo({ ...base, secondReading: { ...base.secondReading, ...means } }, artifact);
    expect(got.raw.b).toBeCloseTo(neutral.raw.b, 12);
    const missing = scorePromo({ ...base, fullReading: { ...base.fullReading, l_hook: null } }, artifact);
    expect(missing.imputed).toEqual(["fullReading.l_hook"]);
  });

  it("accepts lead type and format names as well as letters", () => {
    const op = base.openingReading;
    const named = { ...op, type: { O: "offer", P: "promise", R: "problem_solution", S: "secret", C: "proclamation", T: "story" }[op.type] ?? op.type, fmt: { L: "letter", V: "video", E: "event", X: "not_a_lead" }[op.fmt] ?? op.fmt };
    expect(scorePromo({ ...base, openingReading: named }, artifact).raw.c).toBe(scorePromo(base, artifact).raw.c);
  });
});

describe("helpers", () => {
  it("percentile is the mid-rank", () => {
    expect(percentile([1, 2, 3, 4], 0)).toBe(0);
    expect(percentile([1, 2, 3, 4], 2)).toBe(0.375);
    expect(percentile([1, 2, 3, 4], 9)).toBe(1);
  });

  it("averageRuns averages numbers and keeps the first category", () => {
    expect(averageRuns([{ a: 1, kind: "full" }, { a: 2, kind: "partial" }])).toEqual({ a: 1.5, kind: "full" });
  });
});
