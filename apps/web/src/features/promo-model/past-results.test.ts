import { describe, expect, it } from "vitest";
import { buildPastResults, pastSource, PAST_MIN, type PastPrediction } from "./past-results";

let counter = 0;
function row(overrides: Partial<PastPrediction> = {}): PastPrediction {
  counter += 1;
  return {
    id: `p${String(counter).padStart(4, "0")}`,
    codeKey: `CODE${counter}`,
    bucket: "front_end",
    modelVersion: "v1.2",
    scoredAt: new Date("2026-12-01T00:00:00Z"),
    percentile: 0.5,
    scoreCopy: 0,
    band: "middle",
    resultRank: 0.5,
    trained: false,
    source: "import",
    ...overrides,
  };
}

describe("pastSource", () => {
  it("groups promos.source into sources people recognise", () => {
    expect(pastSource("intel-video:abc")).toBe("video");
    expect(pastSource("intel-email:abc")).toBe("email");
    expect(pastSource("ispy-promo:abc")).toBe("ispy");
    expect(pastSource("past-data:abc")).toBe("import");
    expect(pastSource("oxfordhub")).toBe("import");
    expect(pastSource("imported")).toBe("import");
    expect(pastSource("results_records")).toBe("reporting");
    expect(pastSource("import:testbed_full")).toBe("import");
    expect(pastSource("oxfordhub:123")).toBe("import");
    expect(pastSource("vault:Resources/x.docx")).toBe("import");
    expect(pastSource("upload")).toBe("upload");
    expect(pastSource(null)).toBe("other");
  });
});

describe("buildPastResults", () => {
  it("keeps training promos apart from the promos the model never saw", () => {
    const fresh = Array.from({ length: 12 }, (_, i) => row({ percentile: i / 11, resultRank: i / 11, scoreCopy: i, band: i < 4 ? "low" : i < 8 ? "middle" : "high" }));
    const trained = Array.from({ length: 12 }, (_, i) => row({ trained: true, percentile: i / 11, resultRank: 1 - i / 11 }));
    const [v] = buildPastResults([...fresh, ...trained], ["v1.2"]);
    expect(v!.notTrained.n).toBe(12);
    expect(v!.trained.n).toBe(12);
    expect(v!.notTrained.all.status === "ok" && v!.notTrained.all.r).toBeCloseTo(1);
    expect(v!.notTrained.copyOnly.status === "ok" && v!.notTrained.copyOnly.r).toBeCloseTo(1);
    expect(v!.trained.all.status === "ok" && v!.trained.all.r).toBeCloseTo(-1);
    expect(v!.notTrained.bands.map((b) => b.n)).toEqual([4, 4, 4]);
    expect(v!.notTrained.sources).toEqual([{ source: "import", label: expect.any(String), n: 12 }]);
  });

  it("counts a code once per version: its latest scoring, even when the bucket changed", () => {
    const rows = [
      row({ codeKey: "SAME", band: "low", scoredAt: new Date("2026-11-01T00:00:00Z") }),
      row({ codeKey: "SAME", band: "high", bucket: "back_end", scoredAt: new Date("2026-12-01T00:00:00Z") }),
      row({ codeKey: "SAME", modelVersion: "v1" }),
    ];
    const results = buildPastResults(rows, ["v1.2", "v1"]);
    expect(results.map((r) => r.version)).toEqual(["v1.2", "v1"]);
    expect(results[0]!.notTrained.n).toBe(1);
    expect(results[0]!.notTrained.bands.find((b) => b.band === "high")!.n).toBe(1);
    expect(results[0]!.notTrained.bands.find((b) => b.band === "low")!.n).toBe(0);
    expect(results[1]!.notTrained.n).toBe(1);
  });

  it("says not enough below the minimum", () => {
    const [v] = buildPastResults(Array.from({ length: PAST_MIN - 1 }, (_, i) => row({ percentile: i, resultRank: i })));
    expect(v!.notTrained.all).toEqual({ status: "not_enough", n: PAST_MIN - 1 });
  });

  it("splits front-end and back-end", () => {
    const rows = [
      ...Array.from({ length: 10 }, (_, i) => row({ bucket: "front_end", percentile: i, resultRank: i })),
      ...Array.from({ length: 10 }, (_, i) => row({ bucket: "back_end", percentile: i, resultRank: -i })),
    ];
    const [v] = buildPastResults(rows);
    expect(v!.notTrained.frontEnd.status === "ok" && v!.notTrained.frontEnd.r).toBeCloseTo(1);
    expect(v!.notTrained.backEnd.status === "ok" && v!.notTrained.backEnd.r).toBeCloseTo(-1);
  });
});
