/**
 * Promo Model v1: the monthly tracking report (CLAUDE_CODE_INSTRUCTIONS Part 2, "What to report, monthly" and
 * "Alarms"). Given frozen predictions and their 30-day pull ranks, it computes the rolling correlation with a
 * bootstrap range, each part on its own, band averages, the within-product check, the biggest misses, coverage and
 * the alarms. It also measures each rule's live evidence (rules.ts).
 *
 * Pure: no database. load-tracking.ts feeds it; the console page and the promo-model.brain job show it.
 * Only genuine pre-mail predictions (parts.context "pre_mail"; a missing context is a backtest) count: backtests are
 * only counted apart. Of those, only predictions made before the code's first sale (not late) and not re-runs are
 * judged. Ranks and correlations only: never revenue.
 */
import { RULE_MIN_N, type PromoRule } from "./rules";

export type TrackedBucket = "front_end" | "back_end";
export type TrackedBand = "low" | "middle" | "high";

export type TrackedPrediction = {
  id: string;
  codeKey: string | null;
  creativeCode: string | null;
  product: string;
  bucket: string;
  scoredAt: Date;
  mailMonth: Date | null;
  scoreFinal: number;
  scoreCopy: number;
  scoreProductAvg: number;
  scoreH2h: number;
  /** The prediction as a percentile (0–1), comparable with pull rank. */
  percentile: number;
  band: string;
  late: boolean;
  pullRank: number | null;
  pullMeasuredAt: Date | null;
  /** From the code's frozen 30-day pull: first sale more than 60 days after the mail month. */
  isRerun: boolean;
  /** Scored in the pre-mail context (parts.context === "pre_mail"). False: a backtest, never judged or covered. */
  preMail: boolean;
  /** The model version that made the prediction (promo_predictions.model_version). */
  modelVersion: string;
};

/** A version's five-period test (promo_model_versions.metrics): what its live results should be compared with. */
export type VersionBaseline = { final: number; frontEnd: number | null; backEnd: number | null };

/** A registered model version, for grouping the live results. */
export type TrackedVersion = { id: string; status: string; baseline: VersionBaseline | null };

/** One version's live results next to its own five-period baseline. */
export type VersionTracking = {
  version: string;
  status: string | null;
  baseline: VersionBaseline | null;
  /** Judged predictions of record made with this version. */
  measured: number;
  /** Pre-mail predictions of record made with this version (measured or not). */
  predictions: number;
  rolling: { all: Correlation; frontEnd: Correlation; backEnd: Correlation };
};

/** The scoring context stored in a prediction's parts: only "pre_mail" counts; anything else is a backtest. */
export const isPreMail = (parts: unknown): boolean => Boolean(parts && typeof parts === "object" && (parts as { context?: unknown }).context === "pre_mail");

/** Below this many measured promos no correlation is reported ("Not enough yet"). */
export const MIN_MEASURED = 30;
/** The rolling window: the latest 50 measured promos. */
export const ROLLING_WINDOW = 50;
export const ALARM_R = 0.35;
export const LATE_SHARE_ALARM = 0.2;
export const DRIFT_ALARM = 0.5;
export const BOOTSTRAP_SAMPLES = 2000;
export const MISSES_EACH_WAY = 5;

// ── Statistics ──────────────────────────────────────────────────────────────

/** Ranks 1..n, ties get their average rank. */
export function ranks(values: readonly number[]): number[] {
  const order = values.map((value, index) => ({ value, index })).sort((a, b) => a.value - b.value);
  const out = new Array<number>(values.length);
  for (let i = 0; i < order.length; ) {
    let j = i;
    while (j + 1 < order.length && order[j + 1]!.value === order[i]!.value) j += 1;
    const rank = (i + j) / 2 + 1;
    for (let k = i; k <= j; k += 1) out[order[k]!.index] = rank;
    i = j + 1;
  }
  return out;
}

function pearson(x: readonly number[], y: readonly number[]): number | null {
  const n = x.length;
  if (n < 3 || y.length !== n) return null;
  const mx = x.reduce((s, v) => s + v, 0) / n;
  const my = y.reduce((s, v) => s + v, 0) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i += 1) {
    const dx = x[i]! - mx;
    const dy = y[i]! - my;
    sxy += dx * dy;
    sxx += dx * dx;
    syy += dy * dy;
  }
  if (sxx === 0 || syy === 0) return null;
  return sxy / Math.sqrt(sxx * syy);
}

/** Spearman rank correlation; null when either side has no spread or fewer than 3 pairs. */
export function spearman(x: readonly number[], y: readonly number[]): number | null {
  if (x.length !== y.length || x.length < 3) return null;
  return pearson(ranks(x), ranks(y));
}

/** A small seeded random generator (mulberry32), so a report is reproducible. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function quantile(sorted: readonly number[], q: number): number {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}

/** Bootstrap 95% range of the Spearman correlation (resampling pairs, seeded). */
export function bootstrapRange(x: readonly number[], y: readonly number[], options: { samples?: number; seed?: number } = {}): [number, number] | null {
  const n = x.length;
  if (n < 3) return null;
  const rand = seededRandom(options.seed ?? 20261130);
  const samples = options.samples ?? BOOTSTRAP_SAMPLES;
  const values: number[] = [];
  const bx = new Array<number>(n);
  const by = new Array<number>(n);
  for (let s = 0; s < samples; s += 1) {
    for (let i = 0; i < n; i += 1) {
      const pick = Math.floor(rand() * n);
      bx[i] = x[pick]!;
      by[i] = y[pick]!;
    }
    const r = spearman(bx, by);
    if (r !== null) values.push(r);
  }
  if (values.length < samples / 2) return null;
  values.sort((a, b) => a - b);
  return [quantile(values, 0.025), quantile(values, 0.975)];
}

export type Correlation =
  | { status: "ok"; r: number; low: number; high: number; n: number }
  | { status: "not_enough"; n: number };

/** Spearman with a bootstrap range, or "not enough yet" below the minimum. */
export function correlation(x: readonly number[], y: readonly number[], options: { min?: number; seed?: number; samples?: number } = {}): Correlation {
  const n = x.length;
  if (n < (options.min ?? MIN_MEASURED)) return { status: "not_enough", n };
  const r = spearman(x, y);
  const range = r === null ? null : bootstrapRange(x, y, options);
  if (r === null || !range) return { status: "not_enough", n };
  return { status: "ok", r, low: range[0], high: range[1], n };
}

function mean(values: readonly number[]): number | null {
  return values.length ? values.reduce((s, v) => s + v, 0) / values.length : null;
}

/** Subtract each group's mean (groups with at least `min` members; others are dropped). */
function demeanByGroup<T>(rows: readonly T[], group: (row: T) => string, x: (row: T) => number, y: (row: T) => number, min = 3): { x: number[]; y: number[]; groups: number } {
  const byGroup = new Map<string, T[]>();
  for (const row of rows) byGroup.set(group(row), [...(byGroup.get(group(row)) ?? []), row]);
  const out = { x: [] as number[], y: [] as number[], groups: 0 };
  for (const members of byGroup.values()) {
    if (members.length < min) continue;
    out.groups += 1;
    const mx = mean(members.map(x))!;
    const my = mean(members.map(y))!;
    for (const row of members) {
      out.x.push(x(row) - mx);
      out.y.push(y(row) - my);
    }
  }
  return out;
}

// ── The report ──────────────────────────────────────────────────────────────

export type BandAverage = { band: TrackedBand; avgPullRank: number | null; n: number };

export type Miss = {
  predictionId: string;
  creativeCode: string | null;
  product: string;
  bucket: string;
  band: string;
  /** Predicted percentile (0–1). */
  predicted: number;
  pullRank: number;
  /** pullRank − predicted: positive did better than predicted. */
  gap: number;
};

export type AlarmState = "ok" | "alarm" | "not_enough" | "not_checked";

export type Alarm = { id: "rolling_r" | "copy_adds_nothing" | "bands" | "late" | "drift"; label: string; state: AlarmState; detail: string };

export type Coverage = {
  /** Distinct creative codes first mailed in the month (from Reporting's mail dates), when known. */
  mailed: number | null;
  /** Predictions in the month made before the code's first sale. */
  scoredBefore: number;
  scoredLate: number;
  /** Share of the month's predictions scored late (0–1), null without predictions. */
  lateShare: number | null;
  /** Measured, judged predictions in total (not late, not re-runs). */
  withResults: number;
  /** Of those, measured during the month. */
  measuredThisMonth: number;
  /** Measured re-runs, reported apart and never judged. */
  reruns: number;
  /** Backtests (not scored before mailing) made during the month: counted apart, never judged or in the numbers above. */
  backtests: number;
};

export type DriftInput = { checkedAt: string; maxMove: number; question?: string | null; providerChanged?: string | null } | null;

export type TrackingReport = {
  /** YYYY-MM. */
  month: string;
  generatedAt: string;
  measured: number;
  rolling: { all: Correlation; frontEnd: Correlation; backEnd: Correlation };
  parts: { copy: Correlation; productAvg: Correlation; h2h: Correlation; copyPlusProduct: Correlation };
  /** Gain of copy + product average over product average alone (rank-average), when both are reported. */
  copyGain: number | null;
  copyAddsNothing: boolean | null;
  bands: BandAverage[];
  withinProduct: Correlation & { products?: number };
  misses: { above: Miss[]; below: Miss[]; from: "month" | "latest" };
  coverage: Coverage;
  alarms: Alarm[];
  /** Live results by model version (the version of each prediction of record), production first. */
  byVersion: VersionTracking[];
};

const monthOf = (date: Date) => date.toISOString().slice(0, 7);

/** The month a run reports on: the day before `now` (a run on the 1st reports the month just ended). */
export function reportMonth(now: Date): string {
  return monthOf(new Date(now.getTime() - 24 * 60 * 60 * 1000));
}

export function previousMonth(month: string): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

/** Keep the first prediction per code and bucket (a re-score adds a row; the first one is the prediction of record). */
export function firstPredictions(rows: readonly TrackedPrediction[]): TrackedPrediction[] {
  const sorted = [...rows].sort((a, b) => a.scoredAt.getTime() - b.scoredAt.getTime() || a.id.localeCompare(b.id));
  const seen = new Set<string>();
  const out: TrackedPrediction[] = [];
  for (const row of sorted) {
    const key = row.codeKey ? `${row.bucket}:${row.codeKey}` : `id:${row.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(row);
  }
  return out;
}

/** The predictions that judge the model: pre-mail, measured, made before the first sale, not re-runs; newest result first. */
export function judgedPredictions(rows: readonly TrackedPrediction[]): (TrackedPrediction & { pullRank: number })[] {
  return firstPredictions(rows.filter((row) => row.preMail))
    .filter((row): row is TrackedPrediction & { pullRank: number } => row.pullRank !== null && !row.late && !row.isRerun)
    .sort((a, b) => (b.pullMeasuredAt?.getTime() ?? 0) - (a.pullMeasuredAt?.getTime() ?? 0) || b.scoredAt.getTime() - a.scoredAt.getTime());
}

function rankAverage(a: readonly number[], b: readonly number[]): number[] {
  const ra = ranks(a);
  const rb = ranks(b);
  return ra.map((value, i) => value + rb[i]!);
}

const fmt = (r: number) => `${r < 0 ? "−" : "+"}${Math.abs(r).toFixed(2)}`;

export type TrackingInput = {
  predictions: readonly TrackedPrediction[];
  month: string;
  now?: Date;
  /** Distinct codes first mailed in the month (Reporting), when known. */
  mailed?: number | null;
  /** Last month's report, for "copy adds nothing two months running". */
  previous?: Pick<TrackingReport, "copyAddsNothing"> | null;
  drift?: DriftInput;
  /** Registered versions with their baselines (promo_model_versions), production first. */
  versions?: readonly TrackedVersion[];
  seed?: number;
  samples?: number;
};

export function buildTrackingReport(input: TrackingInput): TrackingReport {
  const now = input.now ?? new Date();
  const opts = { seed: input.seed, samples: input.samples };
  const all = firstPredictions(input.predictions.filter((row) => row.preMail));
  const judged = judgedPredictions(input.predictions);
  const latest = judged.slice(0, ROLLING_WINDOW);
  const corr = (rows: typeof judged, score: (row: TrackedPrediction) => number) => correlation(rows.map(score), rows.map((row) => row.pullRank), opts);

  const bucket = (name: TrackedBucket) => judged.filter((row) => row.bucket === name).slice(0, ROLLING_WINDOW);
  const rolling = { all: corr(latest, (row) => row.scoreFinal), frontEnd: corr(bucket("front_end"), (row) => row.scoreFinal), backEnd: corr(bucket("back_end"), (row) => row.scoreFinal) };

  const copyPlusProductScores = rankAverage(
    latest.map((row) => row.scoreCopy),
    latest.map((row) => row.scoreProductAvg),
  );
  const parts = {
    copy: corr(latest, (row) => row.scoreCopy),
    productAvg: corr(latest, (row) => row.scoreProductAvg),
    h2h: corr(latest, (row) => row.scoreH2h),
    copyPlusProduct: correlation(copyPlusProductScores, latest.map((row) => row.pullRank), opts),
  };
  const copyGain = parts.copyPlusProduct.status === "ok" && parts.productAvg.status === "ok" ? parts.copyPlusProduct.r - parts.productAvg.r : null;
  const copyAddsNothing = copyGain === null ? null : copyGain <= 0;

  const bands: BandAverage[] = (["low", "middle", "high"] as const).map((band) => {
    const members = judged.filter((row) => row.band === band);
    return { band, avgPullRank: mean(members.map((row) => row.pullRank)), n: members.length };
  });

  const within = demeanByGroup(judged, (row) => `${row.bucket}:${row.product}`, (row) => row.scoreFinal, (row) => row.pullRank);
  const withinProduct = { ...correlation(within.x, within.y, opts), products: within.groups };

  const thisMonth = judged.filter((row) => row.pullMeasuredAt && monthOf(row.pullMeasuredAt) === input.month);
  const missPool = thisMonth.length ? thisMonth : latest;
  const misses = missPool
    .map((row): Miss => ({ predictionId: row.id, creativeCode: row.creativeCode, product: row.product, bucket: row.bucket, band: row.band, predicted: row.percentile, pullRank: row.pullRank, gap: row.pullRank - row.percentile }))
    .sort((a, b) => b.gap - a.gap);
  const above = misses.filter((miss) => miss.gap > 0).slice(0, MISSES_EACH_WAY);
  const below = misses.filter((miss) => miss.gap < 0).reverse().slice(0, MISSES_EACH_WAY);

  const inMonth = all.filter((row) => monthOf(row.mailMonth ?? row.scoredAt) === input.month);
  const scoredLate = inMonth.filter((row) => row.late).length;
  const coverage: Coverage = {
    mailed: input.mailed ?? null,
    scoredBefore: inMonth.length - scoredLate,
    scoredLate,
    lateShare: inMonth.length ? scoredLate / inMonth.length : null,
    withResults: judged.length,
    measuredThisMonth: thisMonth.length,
    reruns: all.filter((row) => row.pullRank !== null && row.isRerun).length,
    backtests: input.predictions.filter((row) => !row.preMail && monthOf(row.scoredAt) === input.month).length,
  };

  const alarms: Alarm[] = [];
  const r = rolling.all;
  alarms.push(
    r.status !== "ok"
      ? { id: "rolling_r", label: "Rolling correlation", state: "not_enough", detail: `Not enough yet: ${r.n} of ${MIN_MEASURED} promos measured.` }
      : r.n >= ROLLING_WINDOW && r.r < ALARM_R
        ? { id: "rolling_r", label: "Rolling correlation", state: "alarm", detail: `${fmt(r.r)} on ${r.n} promos is below +0.35.` }
        : r.low <= 0
          ? { id: "rolling_r", label: "Rolling correlation", state: "alarm", detail: `The range (${fmt(r.low)} to ${fmt(r.high)}) includes zero.` }
          : { id: "rolling_r", label: "Rolling correlation", state: "ok", detail: `${fmt(r.r)} (${fmt(r.low)} to ${fmt(r.high)}) on ${r.n} promos.` },
  );
  alarms.push(
    copyAddsNothing === null
      ? { id: "copy_adds_nothing", label: "Copy adds to product average", state: "not_enough", detail: "Needs 30 measured promos." }
      : copyAddsNothing && input.previous?.copyAddsNothing === true
        ? { id: "copy_adds_nothing", label: "Copy adds to product average", state: "alarm", detail: "The copy score added nothing over the product average for two months running." }
        : { id: "copy_adds_nothing", label: "Copy adds to product average", state: "ok", detail: copyAddsNothing ? "Added nothing this month (alarm if it happens again next month)." : `Adds ${fmt(copyGain!)} over product average alone.` },
  );
  const low = bands[0]!;
  const high = bands[2]!;
  alarms.push(
    low.n < 3 || high.n < 3 || low.avgPullRank === null || high.avgPullRank === null
      ? { id: "bands", label: "High band above Low", state: "not_enough", detail: `Needs 3 measured promos in each (Low ${low.n}, High ${high.n}).` }
      : high.avgPullRank > low.avgPullRank
        ? { id: "bands", label: "High band above Low", state: "ok", detail: `High ${high.avgPullRank.toFixed(2)} vs Low ${low.avgPullRank.toFixed(2)}.` }
        : { id: "bands", label: "High band above Low", state: "alarm", detail: `High ${high.avgPullRank.toFixed(2)} is not above Low ${low.avgPullRank.toFixed(2)}.` },
  );
  alarms.push(
    coverage.lateShare === null
      ? { id: "late", label: "Late scoring under 20%", state: "not_enough", detail: "No promos scored this month." }
      : coverage.lateShare > LATE_SHARE_ALARM
        ? { id: "late", label: "Late scoring under 20%", state: "alarm", detail: `${scoredLate} of ${inMonth.length} (${Math.round(coverage.lateShare * 100)}%) were scored after their first sale.` }
        : { id: "late", label: "Late scoring under 20%", state: "ok", detail: `${scoredLate} of ${inMonth.length} scored late.` },
  );
  const drift = input.drift ?? null;
  alarms.push(
    !drift
      ? { id: "drift", label: "Reader drift", state: "not_checked", detail: "The 20-promo re-read has not run yet." }
      : drift.providerChanged || drift.maxMove > DRIFT_ALARM
        ? {
            id: "drift",
            label: "Reader drift",
            state: "alarm",
            detail: [drift.maxMove > DRIFT_ALARM ? `${drift.question ?? "An answer"} moved ${drift.maxMove.toFixed(1)} on the 20-promo check.` : "", drift.providerChanged ? `The provider changed the reader model (${drift.providerChanged}).` : ""].filter(Boolean).join(" "),
          }
        : { id: "drift", label: "Reader drift", state: "ok", detail: `Largest move ${drift.maxMove.toFixed(1)} (checked ${drift.checkedAt}).` },
  );

  const byVersion = versionTracking(all, judged, input.versions ?? [], corr);

  return {
    month: input.month,
    generatedAt: now.toISOString(),
    measured: judged.length,
    rolling,
    parts,
    copyGain,
    copyAddsNothing,
    bands,
    withinProduct,
    misses: { above, below, from: thisMonth.length ? "month" : "latest" },
    coverage,
    alarms,
    byVersion,
  };
}

/**
 * The rolling correlations of each model version's own predictions of record (the latest 50 measured), next to the
 * version's five-period baseline. A prediction counts for the version that made it: a v1 prediction re-scored with a
 * later version still counts for v1 (the first prediction is the prediction of record).
 */
function versionTracking<T extends TrackedPrediction & { pullRank: number }>(
  all: readonly TrackedPrediction[],
  judged: readonly T[],
  versions: readonly TrackedVersion[],
  corr: (rows: T[], score: (row: TrackedPrediction) => number) => Correlation,
): VersionTracking[] {
  const ids = [...versions.map((v) => v.id)];
  for (const row of all) if (!ids.includes(row.modelVersion)) ids.push(row.modelVersion);
  return ids
    .map((id) => {
      const known = versions.find((v) => v.id === id) ?? null;
      const mine = judged.filter((row) => row.modelVersion === id);
      const latest = (rows: T[]) => rows.slice(0, ROLLING_WINDOW);
      const final = (row: TrackedPrediction) => row.scoreFinal;
      return {
        version: id,
        status: known?.status ?? null,
        baseline: known?.baseline ?? null,
        measured: mine.length,
        predictions: all.filter((row) => row.modelVersion === id).length,
        rolling: {
          all: corr(latest(mine), final),
          frontEnd: corr(latest(mine.filter((row) => row.bucket === "front_end")), final),
          backEnd: corr(latest(mine.filter((row) => row.bucket === "back_end")), final),
        },
      };
    })
    .filter((v) => v.predictions > 0 || v.status === "production");
}

// ── Live evidence on the rules ──────────────────────────────────────────────

/** A judged prediction with the reader answers it was scored from (numbers only, averaged over runs). */
export type AnsweredPrediction = { product: string; bucket: string; pullRank: number; answers: Readonly<Record<string, number>> };

export type RuleEvidence = { ruleId: string; key: string | null; correlation: Correlation; verdict: "not_enough" | "confirming" | "near_zero" | "reversing" | "unclear" | "not_measured" };

/**
 * A rule's live evidence: Spearman of its first answer key with pull rank, in its scope (within product: after
 * removing each product's average; back-end / front-end: that bucket only). Verdict against the testbed sign.
 */
export function ruleEvidence(rule: PromoRule, rows: readonly AnsweredPrediction[], options: { seed?: number; samples?: number } = {}): RuleEvidence {
  const key = rule.answerKeys.find((candidate) => rows.some((row) => typeof row.answers[candidate] === "number")) ?? rule.answerKeys[0] ?? null;
  if (!key) return { ruleId: rule.id, key: null, correlation: { status: "not_enough", n: 0 }, verdict: "not_measured" };
  let scoped = rows.filter((row) => typeof row.answers[key] === "number");
  if (rule.scope === "back_end") scoped = scoped.filter((row) => row.bucket === "back_end");
  if (rule.scope === "front_end") scoped = scoped.filter((row) => row.bucket === "front_end");
  let x = scoped.map((row) => row.answers[key]!);
  let y = scoped.map((row) => row.pullRank);
  if (rule.scope === "within_product") {
    const within = demeanByGroup(scoped, (row) => `${row.bucket}:${row.product}`, (row) => row.answers[key]!, (row) => row.pullRank);
    x = within.x;
    y = within.y;
  }
  const result = correlation(x, y, { min: RULE_MIN_N, ...options });
  if (result.status !== "ok") return { ruleId: rule.id, key, correlation: result, verdict: "not_enough" };
  const expected = rule.r === null ? 0 : Math.sign(rule.r);
  let verdict: RuleEvidence["verdict"] = "unclear";
  if (Math.abs(result.r) < 0.05) verdict = "near_zero";
  else if (expected !== 0 && (result.low > 0 || result.high < 0)) verdict = Math.sign(result.r) === expected ? "confirming" : "reversing";
  return { ruleId: rule.id, key, correlation: result, verdict };
}

/** Numeric answers of a prediction's readings, averaged per key across runs. Text and category answers are skipped. */
export function averageAnswers(readings: readonly { part: string; answers: unknown }[], parts: readonly string[] = ["r1", "r2", "opening"]): Record<string, number> {
  const sums = new Map<string, { sum: number; n: number }>();
  for (const reading of readings) {
    if (!parts.includes(reading.part) || !reading.answers || typeof reading.answers !== "object") continue;
    for (const [key, value] of Object.entries(reading.answers as Record<string, unknown>)) {
      if (typeof value !== "number" || !Number.isFinite(value)) continue;
      const entry = sums.get(key) ?? { sum: 0, n: 0 };
      entry.sum += value;
      entry.n += 1;
      sums.set(key, entry);
    }
  }
  return Object.fromEntries([...sums].map(([key, entry]) => [key, entry.sum / entry.n]));
}

export const VERDICT_LABELS: Record<RuleEvidence["verdict"], string> = {
  not_enough: "Not enough yet",
  confirming: "Confirming",
  near_zero: "Near zero",
  reversing: "Reversing",
  unclear: "Unclear",
  not_measured: "Not measured by a reader",
};

export function formatCorrelation(c: Correlation): string {
  return c.status === "ok" ? `${fmt(c.r)} (${fmt(c.low)} to ${fmt(c.high)}), n = ${c.n}` : `Not enough yet (${c.n} of ${MIN_MEASURED})`;
}
