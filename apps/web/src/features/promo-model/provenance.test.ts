import { describe, expect, it } from "vitest";
import { predictionJson } from "../agents/promo-model-json";
import { copyOnlyRange, copyRangeData } from "./copy-range";
import { llmLine, llmUses, modelDisplayName, promoModelName } from "./provenance";
import { predictionView } from "./view";

describe("model display names", () => {
  it("maps model ids to friendly names", () => {
    expect(modelDisplayName("claude-opus-5-5")).toBe("Claude Opus 5.5");
    expect(modelDisplayName("claude-sonnet-4-5-20250929")).toBe("Claude Sonnet 4.5");
    expect(modelDisplayName("claude-3-5-sonnet-20241022")).toBe("Claude Sonnet 3.5");
    expect(modelDisplayName("anthropic/claude-sonnet-4.5")).toBe("Claude Sonnet 4.5");
    expect(modelDisplayName("claude-testbed")).toBe("Claude (testbed readings)");
    expect(modelDisplayName("google/gemini-2.5-pro")).toBe("Gemini 2.5 Pro");
    expect(modelDisplayName("openai/gpt-5")).toBe("GPT-5");
    expect(modelDisplayName("something-else")).toBe("something-else");
    expect(modelDisplayName("")).toBe("Default model");
  });
  it("groups the LLMs by name with their roles", () => {
    const uses = llmUses({ r1: "claude-opus-5-5", r2: "claude-opus-5-5", opening: "claude-opus-5-5", h2h: "claude-opus-5-5", transcribe: "claude-sonnet-4-5" });
    expect(llmLine(uses)).toBe("Claude Opus 5.5 (readers, head-to-head judge), Claude Sonnet 4.5 (vision transcription)");
    expect(uses[0]!.parts).toEqual(["r1", "r2", "opening", "h2h"]);
    expect(llmUses({ r1: null, r2: "" })).toEqual([]);
  });
  it("names the Promo Analyzer model from the prediction's version, never assuming one", () => {
    expect(promoModelName("v1")).toBe("Promo Model v1");
    expect(promoModelName("v1.1")).toBe("Promo Model v1.1");
    expect(promoModelName("2")).toBe("Promo Model v2");
    expect(promoModelName(null)).toBe("Promo Model (version unknown)");
  });
});

describe("copy-only likely range", () => {
  it("is the middle two-thirds of where the 20 nearest test promos landed", () => {
    const pairs: [number, number][] = Array.from({ length: 40 }, (_, i) => [i / 40, i / 40]);
    const r = copyOnlyRange(0.5, "front_end", "v1", pairs)!;
    expect(r.n).toBe(20);
    expect(r.low).toBeLessThan(0.5);
    expect(r.high).toBeGreaterThan(0.5);
    expect(r.high - r.low).toBeCloseTo((19 / 40) * (2 / 3), 5);
  });
  it("comes from the stored out-of-fold pairs, per bucket", () => {
    for (const bucket of ["front_end", "back_end"] as const) {
      for (const p of [0.05, 0.5, 0.87, 0.99]) {
        for (const version of ["v1", "v1.2"]) {
          const r = copyOnlyRange(p, bucket, version)!;
          expect(r.n).toBe(20);
          expect(r.low).toBeGreaterThanOrEqual(0);
          expect(r.high).toBeLessThanOrEqual(1);
          expect(r.high).toBeGreaterThan(r.low);
        }
      }
    }
    // A high copy-only back-end prediction: wide, not a bare 87th.
    const be = copyOnlyRange(0.87, "back_end", "v1")!;
    expect(be.high - be.low).toBeGreaterThan(0.2);
  });
  it("uses the pairs of the prediction's own model version", () => {
    expect(copyRangeData("v1")?.modelVersion).toBe("v1");
    expect(copyRangeData("v1.2")?.modelVersion).toBe("v1.2");
    expect(copyRangeData("v1.2")?.fe).not.toEqual(copyRangeData("v1")?.fe);
    expect(copyOnlyRange(0.5, "front_end", "v1.1")).toBeNull();
  });
});

describe("prediction view and agent JSON", () => {
  const row = {
    id: "p1",
    versionId: "v1",
    scoredAt: new Date("2026-12-01T00:00:00Z"),
    modelVersion: "v1.2",
    band: "high",
    percentile: 0.87,
    bucket: "back_end",
    parts: { mode: "copy_only", copy: { percentile: 0.87 }, productAverage: { productCount: 1 }, context: "pre_mail" },
    late: false,
    pullRank: 0.55,
    pullMeasuredAt: new Date("2026-12-20T00:00:00Z"),
    readingIds: [],
    readerModels: { r1: "claude-opus-5-5", r2: "claude-opus-5-5", opening: "claude-opus-5-5" },
  };
  it("carries the model version, the LLMs and a copy-only range", () => {
    const v = predictionView(row, "JA2", "Original", { transcribe: "claude-opus-5-5" });
    expect(v.modelVersion).toBe("v1.2");
    expect(v.range).toMatchObject({ n: 20 });
    // The v1.2 range data, not v1's: the same percentile lands on v1.2's own nearest training promos.
    expect(v.range).toEqual(copyOnlyRange(0.87, "back_end", "v1.2"));
    // The count names its version.
    expect(v.parts.find((x) => x.key === "copy")?.detail).toContain("58 counted traits (v1.2)");
    expect(predictionView({ ...row, modelVersion: "v1" }, "JA2", null).parts.find((x) => x.key === "copy")?.detail).toContain("74 counted traits (v1)");
    // A version with no range data shows none (v1.1 was never shipped).
    expect(predictionView({ ...row, modelVersion: "v1.1" }, "JA2", null).range).toBeNull();
    expect(v.llms?.map((u) => u.roles)).toEqual(["readers, vision transcription"]);
    const json = predictionJson(v);
    expect(json).toMatchObject({ model_version: "v1.2", model_name: "Promo Model v1.2", confidence: "low", llms: [{ name: "Claude Opus 5.5", parts: ["r1", "r2", "opening", "transcribe"] }] });
    expect(json.likely_range).toMatchObject({ test_promos: 20 });
    expect(json.result).toMatchObject({ grade: "B", pull_rank_pct: 55, rerun: false });
    const rerun = predictionView(row, "JA2", null, {}, true);
    expect(rerun.result).toMatchObject({ rerun: true });
    expect(predictionJson(rerun).result).toMatchObject({ rerun: true });
  });
  it("a full prediction has no range", () => {
    const v = predictionView({ ...row, parts: { mode: "full" } }, "TPU", null);
    expect(v.range).toBeNull();
    expect(predictionJson(v)).toMatchObject({ confidence: "normal", likely_range: null });
  });
});
