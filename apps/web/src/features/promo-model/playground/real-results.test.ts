import { describe, expect, it } from "vitest";
import { scorePromo, type PromoModelArtifact } from "../../../../../../modules/promo-studio/model";
import { loadModelArtifact, PRODUCTION_MODEL_VERSION } from "../artifacts";
import { loadTrainingReadings } from "../backfill";
import { PREDICTS_LABEL, REAL_RESULTS_NOTE, realResultsRange, realResultsValue } from "./labels";
import { fixedWeightScore, REAL_RESULTS_MIN_N, realResultsMatch, trainingPullRanks, type RealResultsPromo } from "./score";
import { bootstrapSpearman, spearman } from "./stats";

/**
 * Screening's "Matches real results": Spearman with a 90% bootstrap range, the 15-promo threshold, and scoring stored
 * answers with the production model's FIXED weights (scorePromo, no refit). Pure: no database, no reader.
 */

describe("bootstrapSpearman", () => {
  it("gives a seeded 90% range around the Spearman correlation", () => {
    const x = Array.from({ length: 30 }, (_, i) => i);
    const y = x.map((v, i) => v + ((i * 7) % 11) - 5);
    const r = spearman(x, y)!;
    const a = bootstrapSpearman(x, y, { samples: 500 });
    const b = bootstrapSpearman(x, y, { samples: 500 });
    expect(a).toEqual(b);
    expect(a.low!).toBeLessThanOrEqual(r);
    expect(a.high!).toBeGreaterThanOrEqual(r);
    expect(a.high!).toBeLessThanOrEqual(1);
    // A wider level gives a range at least as wide.
    const wide = bootstrapSpearman(x, y, { samples: 500, level: 0.99 });
    expect(wide.high! - wide.low!).toBeGreaterThanOrEqual(a.high! - a.low!);
  });

  it("is exact for a perfect order and empty with too few pairs", () => {
    const x = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const lows = bootstrapSpearman(x, x, { samples: 200 });
    expect(lows.high).toBeCloseTo(1, 10);
    expect(bootstrapSpearman([1, 2], [1, 2])).toEqual({ low: null, high: null });
    expect(bootstrapSpearman([1, 2, 3], [1, 2])).toEqual({ low: null, high: null });
  });
});

describe("labels", () => {
  it("shows the number with n, the range and the caution", () => {
    expect(realResultsValue(0.4123, 18)).toBe("0.41 (n=18)");
    expect(realResultsValue(-0.2, 12)).toBe("−0.20 (n=12)");
    expect(realResultsValue(null, 5)).toBe("—");
    expect(realResultsRange({ low: 0.12, high: 0.66 })).toBe("90% range 0.12 to 0.66");
    expect(realResultsRange({ low: null, high: null })).toBe("");
    expect(REAL_RESULTS_NOTE).toContain("The Full test is the real measure.");
    expect(PREDICTS_LABEL).toBe("Predicts real results (five-period test)");
  });
});

describe("scoring stored answers with the production model's fixed weights", () => {
  async function promos(art: PromoModelArtifact, count: number): Promise<RealResultsPromo[]> {
    const [file, ranks] = await Promise.all([loadTrainingReadings(), trainingPullRanks()]);
    const traits = Object.fromEntries(art.parts.d.features.filter((f) => f !== "is_backend").map((f) => [f, 0]));
    return file.promos
      .filter((p) => p.r1 && p.r2 && p.opening && ranks.has(p.key))
      .slice(0, count)
      .map((p) => {
        const readings = { r1: p.r1 as Record<string, never>, r2: p.r2 as Record<string, never>, opening: p.opening as Record<string, never>, h2h: null };
        return { key: p.key, product: p.product, bucket: p.bucket === "be" ? "be" : "fe", hasMailMonth: true, traits, pullRank: ranks.get(p.key)!, experiment: readings, yardstick: readings };
      });
  }

  it("scores each promo exactly as the production pipeline does, with no refit", async () => {
    const art = await loadModelArtifact(PRODUCTION_MODEL_VERSION);
    const [p] = await promos(art, 1);
    const direct = scorePromo(
      { bucket: p!.bucket, product: p!.product, fullReading: p!.experiment.r1, secondReading: p!.experiment.r2, openingReading: p!.experiment.opening as never, traits: p!.traits, h2h: null, hasMailMonth: true },
      art,
    ).final;
    expect(fixedWeightScore(p!, p!.experiment, art)).toBeCloseTo(direct, 12);
  });

  it("compares the run and the yardstick with the actual pull rank, and greys out under 15 promos", async () => {
    const art = await loadModelArtifact(PRODUCTION_MODEL_VERSION);
    const twenty = await promos(art, 20);
    const m = realResultsMatch(twenty, art, { samples: 200 });
    expect(m.n).toBe(20);
    expect(m.enough).toBe(true);
    expect(m.modelVersion).toBe(art.version);
    // Same answers on both sides: the same number and range.
    expect(m.experiment).toEqual(m.yardstick);
    const scores = twenty.map((p) => fixedWeightScore(p, p.yardstick, art));
    expect(m.experiment.r).toBeCloseTo(spearman(scores, twenty.map((p) => p.pullRank))!, 12);
    expect(m.experiment.low!).toBeLessThanOrEqual(m.experiment.r!);

    // A reader that answers the opposite way scores differently from the yardstick.
    const flipped = twenty.map((p, i) => ({ ...p, experiment: twenty[twenty.length - 1 - i]!.yardstick }));
    const f = realResultsMatch(flipped, art, { samples: 200 });
    expect(f.yardstick).toEqual(m.yardstick);
    expect(f.experiment.r).not.toBe(m.experiment.r);

    expect(REAL_RESULTS_MIN_N).toBe(15);
    expect(realResultsMatch(twenty.slice(0, 14), art, { samples: 50 }).enough).toBe(false);
    expect(realResultsMatch(twenty.slice(0, 15), art, { samples: 50 }).enough).toBe(true);
  });
});
