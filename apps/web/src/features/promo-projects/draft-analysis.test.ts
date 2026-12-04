import { describe, expect, it } from "vitest";
import type { CopyFactor } from "../promo-model/view-types";
import { compareDrafts, groupScores, type DraftAnalysis } from "./draft-analysis";

/** Draft group scores: questions where more is worse (hype, boring, confusing) count against the group. */
const factor = (key: string, level: number): CopyFactor => ({
  key,
  label: key,
  group: "construction",
  value: { kind: "scale", level, max: 3 },
  status: "held",
  direction: 0,
  gap: false,
  help: "",
});

const flow = (factors: CopyFactor[]) => groupScores(factors).find((g) => g.key === "construction")!.score;

describe("draft group scores", () => {
  it("more hype, boring or confusing passages lower Flow", () => {
    const calm = [factor("r1.pull_through", 3), factor("r1.hype", 0), factor("r1.boring", 0), factor("r1.confusing", 0)];
    const noisy = [factor("r1.pull_through", 3), factor("r1.hype", 3), factor("r1.boring", 3), factor("r1.confusing", 3)];
    expect(flow(calm)).toBe(10);
    expect(flow(noisy)).toBe(3);
  });

  it("less hype since the previous draft counts as better", () => {
    const analysis = (hype: number): DraftAnalysis => ({
      version: 1, modelVersion: "v", bucket: "front_end", bucketNote: null, words: 1, score: 50, band: "middle",
      parts: { full: 50, second: 50, opening: 50, traits: 50 }, groups: [], strengths: [], workOn: [],
      levels: { "r1.hype": hype }, labels: { "r1.hype": "Hype" },
    });
    expect(compareDrafts(analysis(1), analysis(0))).toMatchObject({ better: ["Hype"], worse: [] });
  });
});
