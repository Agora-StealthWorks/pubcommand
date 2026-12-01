import { describe, expect, it } from "vitest";
import { ruleById } from "./rules";
import {
  averageAnswers,
  bootstrapRange,
  buildTrackingReport,
  firstPredictions,
  isPreMail,
  previousMonth,
  ranks,
  reportMonth,
  ruleEvidence,
  seededRandom,
  spearman,
  type AnsweredPrediction,
  type TrackedPrediction,
} from "./tracking";

let counter = 0;
function prediction(overrides: Partial<TrackedPrediction> = {}): TrackedPrediction {
  counter += 1;
  return {
    id: `p${String(counter).padStart(4, "0")}`,
    codeKey: `CODE${counter}`,
    creativeCode: `CODE-${counter}`,
    product: "AAA",
    bucket: "front_end",
    scoredAt: new Date("2026-11-01T00:00:00Z"),
    mailMonth: new Date("2026-11-01T00:00:00Z"),
    scoreFinal: 0.5,
    scoreCopy: 0.5,
    scoreProductAvg: 0.5,
    scoreH2h: 0,
    percentile: 0.5,
    band: "middle",
    late: false,
    pullRank: null,
    pullMeasuredAt: null,
    isRerun: false,
    preMail: true,
    modelVersion: "v1",
    ...overrides,
  };
}

/** n measured predictions whose pull rank follows the score with some noise (seeded). */
function measured(n: number, options: { noise?: number; month?: string; flip?: boolean } = {}): TrackedPrediction[] {
  const rand = seededRandom(7);
  return Array.from({ length: n }, (_, i) => {
    const score = (i + 0.5) / n;
    const rank = Math.min(1, Math.max(0, (options.flip ? 1 - score : score) + (rand() - 0.5) * (options.noise ?? 0.4)));
    const band = score < 1 / 3 ? "low" : score < 2 / 3 ? "middle" : "high";
    return prediction({
      product: ["AAA", "BBB", "CCC"][i % 3]!,
      bucket: i % 2 ? "back_end" : "front_end",
      scoreFinal: score,
      scoreCopy: score,
      scoreProductAvg: rand(),
      scoreH2h: rand() - 0.5,
      percentile: score,
      band,
      pullRank: rank,
      pullMeasuredAt: new Date(`${options.month ?? "2026-11"}-${String((i % 27) + 1).padStart(2, "0")}T00:00:00Z`),
    });
  });
}

const FAST = { samples: 300, seed: 1 };

describe("statistics", () => {
  it("ranks ties by their average and computes Spearman", () => {
    expect(ranks([10, 20, 20, 30])).toEqual([1, 2.5, 2.5, 4]);
    expect(spearman([1, 2, 3, 4], [10, 20, 30, 40])).toBeCloseTo(1);
    expect(spearman([1, 2, 3, 4], [4, 3, 2, 1])).toBeCloseTo(-1);
    expect(spearman([1, 1, 1], [1, 2, 3])).toBeNull();
  });

  it("gives the same bootstrap range for the same seed", () => {
    const x = Array.from({ length: 40 }, (_, i) => i);
    const y = x.map((v, i) => v + ((i * 7) % 11));
    const a = bootstrapRange(x, y, { seed: 3, samples: 500 })!;
    expect(bootstrapRange(x, y, { seed: 3, samples: 500 })).toEqual(a);
    expect(a[0]).toBeLessThan(spearman(x, y)!);
    expect(a[1]).toBeGreaterThan(spearman(x, y)!);
  });

  it("works out the report month and the month before", () => {
    expect(reportMonth(new Date("2026-12-01T12:00:00Z"))).toBe("2026-11");
    expect(reportMonth(new Date("2026-12-15T12:00:00Z"))).toBe("2026-12");
    expect(previousMonth("2027-01")).toBe("2026-12");
    expect(previousMonth("2026-11")).toBe("2026-10");
  });
});

describe("tracking report", () => {
  it("says not enough yet below 30 measured promos", () => {
    const report = buildTrackingReport({ predictions: measured(12), month: "2026-11", ...FAST });
    expect(report.measured).toBe(12);
    expect(report.rolling.all).toEqual({ status: "not_enough", n: 12 });
    expect(report.parts.copy.status).toBe("not_enough");
    expect(report.alarms.find((a) => a.id === "rolling_r")).toMatchObject({ state: "not_enough" });
    expect(report.bands.reduce((sum, band) => sum + band.n, 0)).toBe(12);
  });

  it("leaves out late predictions, re-runs and re-scores", () => {
    const base = measured(31);
    const rescore = { ...base[0]!, id: "zzz-rescore", scoredAt: new Date("2026-11-20T00:00:00Z"), scoreFinal: 0 };
    const late = prediction({ late: true, pullRank: 0.9, pullMeasuredAt: new Date("2026-11-03T00:00:00Z") });
    const rerun = prediction({ isRerun: true, pullRank: 0.1, pullMeasuredAt: new Date("2026-11-03T00:00:00Z") });
    const unmeasured = prediction();
    expect(firstPredictions([rescore, ...base]).find((row) => row.codeKey === base[0]!.codeKey)?.id).toBe(base[0]!.id);
    const report = buildTrackingReport({ predictions: [...base, rescore, late, rerun, unmeasured], month: "2026-11", ...FAST });
    expect(report.measured).toBe(31);
    expect(report.coverage.reruns).toBe(1);
    expect(report.coverage.scoredLate).toBe(1);
  });

  it("judges and covers only pre-mail predictions; backtests are only counted", () => {
    const base = measured(31);
    // Backtests that would wreck the correlation if they were judged.
    const backtests = Array.from({ length: 20 }, (_, i) =>
      prediction({ preMail: false, scoreFinal: i / 20, percentile: i / 20, pullRank: 1 - i / 20, late: i % 2 === 0, pullMeasuredAt: new Date("2026-11-05T00:00:00Z"), scoredAt: new Date("2026-11-10T00:00:00Z") }),
    );
    const withBacktests = buildTrackingReport({ predictions: [...base, ...backtests], month: "2026-11", ...FAST });
    const without = buildTrackingReport({ predictions: base, month: "2026-11", ...FAST });
    expect(withBacktests.measured).toBe(31);
    expect(withBacktests.rolling).toEqual(without.rolling);
    expect(withBacktests.coverage).toEqual({ ...without.coverage, backtests: 20 });
    expect(withBacktests.coverage.scoredLate).toBe(0);
    expect(without.coverage.backtests).toBe(0);
    expect(isPreMail({ context: "pre_mail" })).toBe(true);
    expect(isPreMail({ context: "backtest" })).toBe(false);
    expect(isPreMail({})).toBe(false);
    expect(isPreMail(null)).toBe(false);
  });

  it("reports a positive rolling correlation, band averages and the within-product check", () => {
    const report = buildTrackingReport({ predictions: measured(60, { noise: 0.3 }), month: "2026-11", ...FAST });
    const r = report.rolling.all;
    expect(r.status).toBe("ok");
    if (r.status !== "ok") return;
    expect(r.n).toBe(50);
    expect(r.r).toBeGreaterThan(0.7);
    expect(r.low).toBeGreaterThan(0.35);
    expect(report.rolling.frontEnd.n).toBe(30);
    expect(report.rolling.backEnd.n).toBe(30);
    const [low, , high] = report.bands;
    expect(high!.avgPullRank!).toBeGreaterThan(low!.avgPullRank!);
    expect(report.withinProduct.status).toBe("ok");
    expect(report.withinProduct.products).toBe(6);
    expect(report.alarms.filter((a) => a.state === "alarm")).toEqual([]);
    expect(report.copyAddsNothing).toBe(false);
  });

  it("is reproducible for the same seed", () => {
    const rows = measured(45);
    expect(buildTrackingReport({ predictions: rows, month: "2026-11", now: new Date(0), ...FAST })).toEqual(buildTrackingReport({ predictions: rows, month: "2026-11", now: new Date(0), ...FAST }));
  });

  it("lists the five biggest misses each way", () => {
    const report = buildTrackingReport({ predictions: measured(40), month: "2026-11", ...FAST });
    expect(report.misses.from).toBe("month");
    expect(report.misses.above).toHaveLength(5);
    expect(report.misses.below).toHaveLength(5);
    expect(report.misses.above[0]!.gap).toBeGreaterThanOrEqual(report.misses.above[4]!.gap);
    expect(report.misses.below[0]!.gap).toBeLessThanOrEqual(report.misses.below[4]!.gap);
    expect(report.misses.above.every((miss) => miss.gap > 0)).toBe(true);
    const older = buildTrackingReport({ predictions: measured(40), month: "2027-01", ...FAST });
    expect(older.misses.from).toBe("latest");
  });

  it("raises the alarms from the instructions", () => {
    const flipped = buildTrackingReport({ predictions: measured(55, { flip: true, noise: 0.2 }), month: "2026-11", ...FAST });
    expect(flipped.alarms.find((a) => a.id === "rolling_r")?.state).toBe("alarm");
    expect(flipped.alarms.find((a) => a.id === "bands")?.state).toBe("alarm");

    // Copy adds nothing: alarm only when last month said so too.
    const noCopy = measured(40).map((row, i) => ({ ...row, scoreCopy: (i * 7919) % 13, scoreProductAvg: row.pullRank! }));
    const once = buildTrackingReport({ predictions: noCopy, month: "2026-11", ...FAST });
    expect(once.copyAddsNothing).toBe(true);
    expect(once.alarms.find((a) => a.id === "copy_adds_nothing")?.state).toBe("ok");
    const twice = buildTrackingReport({ predictions: noCopy, month: "2026-11", previous: { copyAddsNothing: true }, ...FAST });
    expect(twice.alarms.find((a) => a.id === "copy_adds_nothing")?.state).toBe("alarm");

    // More than 20% scored late this month.
    const lateRows = [...Array.from({ length: 3 }, () => prediction({ late: true })), ...Array.from({ length: 7 }, () => prediction())];
    const late = buildTrackingReport({ predictions: lateRows, month: "2026-11", ...FAST });
    expect(late.coverage.lateShare).toBeCloseTo(0.3);
    expect(late.alarms.find((a) => a.id === "late")?.state).toBe("alarm");

    // Drift input.
    expect(buildTrackingReport({ predictions: [], month: "2026-11", ...FAST }).alarms.find((a) => a.id === "drift")?.state).toBe("not_checked");
    const drift = buildTrackingReport({ predictions: [], month: "2026-11", drift: { checkedAt: "2026-11-30", maxMove: 0.6, question: "timely" }, ...FAST });
    expect(drift.alarms.find((a) => a.id === "drift")).toMatchObject({ state: "alarm" });
    const changed = buildTrackingReport({ predictions: [], month: "2026-11", drift: { checkedAt: "2026-11-30", maxMove: 0.1, providerChanged: "12 Dec" }, ...FAST });
    expect(changed.alarms.find((a) => a.id === "drift")?.state).toBe("alarm");
  });

  it("flags a range that includes zero", () => {
    const report = buildTrackingReport({ predictions: measured(32, { noise: 3 }), month: "2026-11", ...FAST });
    const r = report.rolling.all;
    if (r.status === "ok" && r.low <= 0) expect(report.alarms.find((a) => a.id === "rolling_r")?.state).toBe("alarm");
    else expect(r.status).toBe("ok");
  });

  it("counts coverage for the month", () => {
    const rows = [prediction(), prediction(), prediction({ late: true }), prediction({ mailMonth: new Date("2026-10-01T00:00:00Z") })];
    const report = buildTrackingReport({ predictions: rows, month: "2026-11", mailed: 9, ...FAST });
    expect(report.coverage).toMatchObject({ mailed: 9, scoredBefore: 2, scoredLate: 1, withResults: 0, reruns: 0 });
  });
});

describe("rule evidence", () => {
  const rows = (n: number, fn: (i: number) => Partial<AnsweredPrediction>): AnsweredPrediction[] =>
    Array.from({ length: n }, (_, i) => ({ product: ["AAA", "BBB"][i % 2]!, bucket: i % 3 ? "front_end" : "back_end", pullRank: (i % 10) / 10, answers: {}, ...fn(i) }));

  it("needs 30 measured promos", () => {
    expect(ruleEvidence(ruleById("new-to-own")!, rows(10, (i) => ({ answers: { x_new_to_own: i % 4 } }))).verdict).toBe("not_enough");
  });

  it("confirms a rule that keeps its sign, and catches one that reverses", () => {
    const good = rows(60, (i) => ({ answers: { x_new_to_own: Math.round(((i % 10) / 10) * 3) } }));
    expect(ruleEvidence(ruleById("new-to-own")!, good, FAST).verdict).toBe("confirming");
    const bad = rows(60, (i) => ({ answers: { x_new_to_own: 3 - Math.round(((i % 10) / 10) * 3) } }));
    expect(ruleEvidence(ruleById("new-to-own")!, bad, FAST).verdict).toBe("reversing");
  });

  it("uses only its bucket for a back-end rule and removes product averages for a within-product rule", () => {
    const data = rows(120, (i) => ({ answers: { x_teach_method: 3 - Math.round(((i % 10) / 10) * 3), l_hook: Math.round(((i % 10) / 10) * 3) } }));
    const teach = ruleEvidence(ruleById("be-teach-yourself")!, data, FAST);
    expect(teach.correlation.n).toBe(40);
    expect(teach.verdict).toBe("confirming");
    const hook = ruleEvidence(ruleById("hook")!, data, FAST);
    expect(hook.key).toBe("l_hook");
    expect(hook.correlation.n).toBe(120);
    expect(hook.verdict).toBe("confirming");
    expect(ruleEvidence(ruleById("market-direction")!, data).verdict).toBe("not_measured");
  });

  it("averages numeric answers across runs and skips text", () => {
    const answers = averageAnswers([
      { part: "r1", answers: { l_hook: 2, strongest: "text" } },
      { part: "r1", answers: { l_hook: 3 } },
      { part: "h2h", answers: { confidence: 4 } },
    ]);
    expect(answers).toEqual({ l_hook: 2.5 });
  });
});

describe("live results by model version", () => {
  it("groups predictions of record by the version that made them, with each version's own baseline", () => {
    const v1 = measured(40);
    const v12 = measured(32, { flip: true }).map((row) => ({ ...row, modelVersion: "v1.2" }));
    // A v1 promo re-scored with v1.2 later: the v1 prediction stays the prediction of record.
    const rescored = { ...v1[0]!, id: "rescore", modelVersion: "v1.2", scoredAt: new Date("2026-11-20T00:00:00Z") };
    const report = buildTrackingReport({
      predictions: [...v1, ...v12, rescored],
      month: "2026-11",
      versions: [
        { id: "v1.2", status: "production", baseline: { final: 0.614, frontEnd: 0.549, backEnd: 0.446 } },
        { id: "v1", status: "retired", baseline: { final: 0.618, frontEnd: 0.558, backEnd: 0.435 } },
        { id: "v1.1", status: "candidate", baseline: null },
      ],
      ...FAST,
    });
    expect(report.byVersion.map((v) => v.version)).toEqual(["v1.2", "v1"]);
    const [prod, old] = report.byVersion;
    expect(prod).toMatchObject({ status: "production", measured: 32, predictions: 32, baseline: { final: 0.614 } });
    expect(old).toMatchObject({ status: "retired", measured: 40, predictions: 40, baseline: { final: 0.618 } });
    expect(old!.rolling.all.status === "ok" && old!.rolling.all.r).toBeGreaterThan(0.5);
    expect(prod!.rolling.all.status === "ok" && prod!.rolling.all.r).toBeLessThan(-0.5);
    expect(report.measured).toBe(72);
  });

  it("lists the production version even before it has predictions, and versions nobody registered", () => {
    const report = buildTrackingReport({
      predictions: [prediction({ modelVersion: "v0" })],
      month: "2026-11",
      versions: [{ id: "v1.2", status: "production", baseline: { final: 0.614, frontEnd: null, backEnd: null } }],
      ...FAST,
    });
    expect(report.byVersion).toEqual([
      expect.objectContaining({ version: "v1.2", status: "production", measured: 0, predictions: 0, rolling: expect.objectContaining({ all: { status: "not_enough", n: 0 } }) }),
      expect.objectContaining({ version: "v0", status: null, baseline: null, predictions: 1 }),
    ]);
  });
});
