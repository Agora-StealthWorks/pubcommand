import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { normalizeCode } from "../../../../../modules/promo-studio/performance";
import { aggregatePairs, computePulls, isComplete, isRerun, percentileRanks, pullBucket, pullReliability, type PullSaleRow } from "./pull";

/**
 * Same-list pull. The parity fixture is made by tools/promo-model-pull-check/make_fixture.py, which runs the
 * testbed's pull.py on a synthetic data set: pull.ts must give the same pulls within 1e-6.
 */
const rows = JSON.parse(readFileSync(new URL("./fixtures/pull-rows.json", import.meta.url), "utf8")) as PullSaleRow[];
const expected = JSON.parse(readFileSync(new URL("./fixtures/pull-expected.json", import.meta.url), "utf8")) as {
  end: string;
  pulls: { codeKey: string; bucket: string; pull: number; pullRank: number; lists: number }[];
};

describe("same-list pull", () => {
  it("matches pull.py on the parity fixture", () => {
    const pulls = computePulls(rows);
    expect(pulls).toHaveLength(expected.pulls.length);
    const byKey = new Map(pulls.map((p) => [`${p.bucket}:${p.codeKey}`, p]));
    for (const want of expected.pulls) {
      const got = byKey.get(`${want.bucket}:${want.codeKey}`);
      expect(got, want.codeKey).toBeDefined();
      expect(Math.abs(got!.pull - want.pull)).toBeLessThan(1e-6);
      expect(Math.abs(got!.pullRank - want.pullRank)).toBeLessThan(1e-6);
      expect(got!.lists).toBe(want.lists);
    }
  });

  it("leaves out code 0, blank vendors, other pub types, promos on two lists and windows that are not over", () => {
    const keys = new Set(computePulls(rows).map((p) => p.codeKey));
    for (const key of ["0", "FXTWO", "FXLATE"]) expect(keys.has(key)).toBe(false);
    const { pairs, end } = aggregatePairs(rows);
    expect(end).toBe(expected.end);
    expect(pairs.some((p) => p.vendor === "")).toBe(false);
    expect(pairs.some((p) => p.codeKey === "0")).toBe(false);
  });

  it("uses the Promo Analyzer code normalizer", () => {
    const { pairs } = aggregatePairs([{ creativeCode: "fx-000", vendor: "A", pubType: "Front-End", saleDate: "2025-01-01", orders: 1, revenue: 1 }]);
    expect(pairs[0]!.codeKey).toBe(normalizeCode("fx-000"));
  });

  it("reads the bucket from Reporting's pub type, ignoring case and dashes", () => {
    expect(pullBucket("Front-End")).toBe("front_end");
    expect(pullBucket("FRONTEND")).toBe("front_end");
    expect(pullBucket("front end")).toBe("front_end");
    expect(pullBucket("Back-End")).toBe("back_end");
    expect(pullBucket("BACKEND")).toBe("back_end");
    expect(pullBucket("MEGA")).toBeNull();
    expect(pullBucket("Product")).toBeNull();
  });

  it("flags re-runs and completeness", () => {
    expect(isRerun("2025-03-03", "2025-01-01")).toBe(true); // 61 days
    expect(isRerun("2025-03-02", "2025-01-01")).toBe(false); // 60 days
    expect(isRerun("2025-03-02", null)).toBe(false);
    expect(isComplete(["2025-01-01", "2025-01-02", "2025-01-03"], "2025-02-02")).toBe(true);
    expect(isComplete(["2025-01-01", "2025-01-02", "2025-01-04"], "2025-02-02")).toBe(false);
  });

  it("gives tied values their average percentile rank", () => {
    expect(percentileRanks([3, 1, 3, 2])).toEqual([0.875, 0.25, 0.875, 0.5]);
  });

  it("measures reliability by splitting the lists in two", () => {
    const { pairs, end } = aggregatePairs(rows);
    const value = pullReliability(pairs, { end: end!, bucket: "front_end", splits: 5 });
    expect(value).not.toBeNull();
    expect(value!).toBeGreaterThan(-1);
    expect(value!).toBeLessThanOrEqual(1);
    expect(pullReliability(pairs, { end: end!, bucket: "front_end", splits: 5 })).toBe(value);
  });
});
