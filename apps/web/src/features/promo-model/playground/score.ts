/**
 * Reader playground scoring: the RESULTS side. Runs after the readings, in code; nothing here reaches a reader.
 *
 * - Full test: the five-period time split, the same test as every Promo Model number (tools/promo-model/reproduce.py).
 *   For each of five dates the model is refitted on the promos launched before it (ridge, random forest, product average,
 *   ph, the artifact's weights) and scores the promos from it on; Spearman with the actual same-list pull, then the
 *   mean over the five dates. Done once with the run's answers and once with the production readers' stored answers on
 *   the same promos (the baseline). A gap under 0.05 is noise.
 * - Screening: how closely the answers agree with the production readers' answers (mean per-question rank correlation
 *   and the exact-match rate), plus a rough "Matches real results": the sample's promos with a measured same-list pull
 *   scored with the production model's FIXED weights (scorePromo, no refit), Spearman with the actual pull rank and a
 *   90% bootstrap range, for the run and for the production reader's stored answers (realResultsMatch). 20 promos are
 *   too few to trust and they helped train the model, so it only spots a clearly worse reader.
 * - Self-agreement (both stages): how closely run 1 and run 2 of the same reader agree, per part.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { averageRuns, scorePromo, type Answer, type PromoModelArtifact } from "../../../../../../modules/promo-studio/model";
import { h2hPosition } from "../h2h-group";
import { rankAgreement } from "../readers/run";
import { QUESTIONS } from "../readers/rubrics";
import { BACKTEST_PARTS, type Backtest, type BacktestPart, type BacktestRow, type Weights } from "./fit";
import { fullRow, medians, openingRow, parseCsv, secondRow, traitsRow } from "./features";
import { bootstrapSpearman, NOISE_LINE, spearman } from "./stats";

/** The training promos' pull ranks (RESULTS), picked key by key. Never passed to a reader. */
let pulls: Promise<Map<string, number>> | null = null;
export function trainingPullRanks(): Promise<Map<string, number>> {
  pulls ??= import("../../../../../../modules/promo-studio/model/artifacts/training-corpus.json").then((m) => {
    const rows = ((m.default ?? m) as unknown as { promos: { key?: unknown; pullRank?: unknown }[] }).promos;
    return new Map(rows.map((r) => [String(r.key ?? ""), Number(r.pullRank)] as const).filter(([k, v]) => k && Number.isFinite(v)));
  });
  return pulls;
}

/**
 * The counted book traits of the training promos as the testbed stored them (book_lesson_features_158.csv). The file
 * also holds results; only the key and the trait columns are kept.
 */
export function loadStoredTraits(dir: string): Map<string, Record<string, number>> {
  const file = join(dir, "book_lesson_features_158.csv");
  if (!existsSync(file)) return new Map();
  const rows = parseCsv(readFileSync(file, "utf8"));
  const skip = new Set(["key", "prod", "guru", "bucket", "pull", "pull_rank", "date", "words", "aff"]);
  return new Map(
    rows.map((r) => [r.key!, Object.fromEntries(Object.entries(r).filter(([k]) => !skip.has(k)).map(([k, v]) => [k, Number(v) || 0]))] as const),
  );
}

type Answers = Record<string, Answer>;

export type ReadingSet = {
  r1: Answers[];
  r2: Answers[];
  opening: Answers[];
  /** The judge's rankings of the promo's group (training keys, best first), one per run; empty: no head-to-head. */
  h2h: string[][];
};

export type ScoreablePromo = { key: string; product: string; backEnd: boolean; month: string; pullRank: number; traits: Record<string, number> };

/** Centred head-to-head score: h = 1 − position/(N−1), minus 0.5; 0 with no group (common.py). */
export function hcOf(key: string, rankings: readonly string[][]): number {
  if (!rankings.length) return 0;
  const pos = h2hPosition(rankings, key);
  if (!pos) return 0;
  return (pos.groupSize > 1 ? 1 - pos.position / (pos.groupSize - 1) : 0.5) - 0.5;
}

/** Feature rows for the five-period test of one reader set (medians are taken over the set's own answers). */
export function backtestRows(promos: readonly ScoreablePromo[], sets: readonly ReadingSet[], art: PromoModelArtifact): BacktestRow[] {
  const r1 = sets.map((s) => averageRuns(s.r1));
  const r2 = sets.map((s) => averageRuns(s.r2));
  const op = sets.map((s) => averageRuns(s.opening));
  const med1 = medians(r1, Object.keys(art.parts.a.impute));
  const med2 = medians(r2, Object.keys(art.parts.b.impute));
  return promos.map((p, i) => ({
    key: p.key, month: p.month, y: p.pullRank, backEnd: p.backEnd, product: p.product, hc: hcOf(p.key, sets[i]!.h2h),
    a: fullRow(art, r1[i]!, med1, p.backEnd), b: secondRow(art, r2[i]!, med2, p.backEnd), c: openingRow(art, op[i]!, p.backEnd), d: traitsRow(art, p.traits, p.backEnd),
  }));
}

export const weightsOf = (art: PromoModelArtifact): Weights => art.weights;

export type PartDelta = { delta: number | null; noise: boolean };
export type FullResults = {
  stage: "full";
  n: number;
  nFe: number;
  nBe: number;
  experiment: Backtest;
  baseline: Backtest;
  /** experiment − baseline (five-period means), per part; `noise` when the gap is under 0.05. */
  delta: Record<BacktestPart, PartDelta>;
  /** Cuts where the run's final score beat the baseline's. */
  cutsWon: number;
  /** Beats production on the final score by more than noise (0.05) and on at least 4 of the 5 dates. */
  winner: boolean;
  selfAgreement: SelfAgreement;
  modelVersion: string;
};

export type ScreeningResults = {
  stage: "screening";
  n: number;
  /** Agreement with the production readers' stored answers, per part. */
  agreement: Record<"r1" | "r2" | "opening", { meanCorrelation: number | null; exactMatch: number | null } | null> & { h2h: { rankAgreement: number | null } | null };
  selfAgreement: SelfAgreement;
  modelVersion: string;
  /**
   * Rough check against real results: the sample's promos with a measured same-list pull, scored with the production
   * model's fixed weights from this run's answers and from the production reader's stored answers. Computed after the
   * readings (in the job, or on page load for older runs); absent or null when none could be computed.
   */
  realResults?: RealResultsMatch | null;
};

export type PlaygroundResults = FullResults | ScreeningResults;
export type SelfAgreement = Partial<Record<"r1" | "r2" | "opening" | "h2h", number | null>>;

export function compareBacktests(experiment: Backtest, baseline: Backtest): { delta: Record<BacktestPart, PartDelta>; cutsWon: number; winner: boolean } {
  const delta = Object.fromEntries(
    BACKTEST_PARTS.map((p) => {
      const e = experiment.parts[p].mean, b = baseline.parts[p].mean;
      const d = e === null || b === null ? null : e - b;
      return [p, { delta: d, noise: d === null || Math.abs(d) < NOISE_LINE }];
    }),
  ) as Record<BacktestPart, PartDelta>;
  const cutsWon = experiment.parts.final.perCut.filter((v, i) => v !== null && baseline.parts.final.perCut[i] !== null && v > baseline.parts.final.perCut[i]!).length;
  const d = delta.final.delta;
  return { delta, cutsWon, winner: d !== null && d > NOISE_LINE && cutsWon >= 4 };
}

const numeric = (part: "r1" | "r2" | "opening") => QUESTIONS[part].filter((q) => q.kind === "int").map((q) => q.key);
const categorical = (part: "r1" | "r2" | "opening") => QUESTIONS[part].filter((q) => q.kind === "enum").map((q) => q.key);
const toNum = (v: Answer) => (typeof v === "number" ? v : Number(v));

/** Mean (or median) per-question rank correlation between two answer sets on the same promos, and the exact-match rate. */
export function answerAgreement(part: "r1" | "r2" | "opening", a: readonly Answers[], b: readonly Answers[], how: "mean" | "median" = "mean"): { meanCorrelation: number | null; exactMatch: number | null } {
  if (a.length !== b.length || a.length < 3) return { meanCorrelation: null, exactMatch: null };
  const rs: number[] = [];
  for (const key of numeric(part)) {
    const x = a.map((r) => toNum(r[key])), y = b.map((r) => toNum(r[key]));
    if (x.some((v) => !Number.isFinite(v)) || y.some((v) => !Number.isFinite(v))) continue;
    const r = spearman(x, y);
    if (r !== null) rs.push(r);
  }
  let same = 0, total = 0;
  for (let i = 0; i < a.length; i += 1) {
    for (const key of numeric(part)) {
      const x = toNum(a[i]![key]), y = toNum(b[i]![key]);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      total += 1;
      if (Math.round(x) === Math.round(y)) same += 1;
    }
    for (const key of categorical(part)) {
      if (a[i]![key] === undefined || b[i]![key] === undefined) continue;
      total += 1;
      if (String(a[i]![key]) === String(b[i]![key])) same += 1;
    }
  }
  const sorted = [...rs].sort((x, y) => x - y);
  const center = !rs.length ? null : how === "mean" ? rs.reduce((s, v) => s + v, 0) / rs.length : sorted.length % 2 ? sorted[sorted.length >> 1]! : (sorted[sorted.length / 2 - 1]! + sorted[sorted.length / 2]!) / 2;
  return { meanCorrelation: center, exactMatch: total ? same / total : null };
}

/** Run 1 vs run 2 of the same reader: median per-question rank correlation (reader-compare's measure); judge: rank agreement. */
export function selfAgreement(runs: { r1: Answers[][]; r2: Answers[][]; opening: Answers[][]; h2h: string[][][] }): SelfAgreement {
  const out: SelfAgreement = {};
  for (const part of ["r1", "r2", "opening"] as const) {
    const pairs = runs[part].filter((r) => r.length >= 2);
    if (pairs.length >= 3) out[part] = answerAgreement(part, pairs.map((r) => r[0]!), pairs.map((r) => r[1]!), "median").meanCorrelation;
  }
  const groups = runs.h2h.filter((r) => r.length >= 2);
  if (groups.length) out.h2h = groups.reduce((s, g) => s + rankAgreement(g[0]!, g[1]!), 0) / groups.length;
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// Screening: "Matches real results" (rough). RESULTS side: computed after the readings, server-side; nothing here
// reaches a reader.

/** Below this many promos with a measured result, the screening's real-results number is shown greyed out. */
export const REAL_RESULTS_MIN_N = 15;

/** One side's readings of one promo, as scorePromo needs them (answers averaged over runs). */
export type FixedWeightReadings = { r1: Answers; r2: Answers; opening: Answers; h2h: { position: number; groupSize: number } | null };

/** A screened promo with a measured same-list pull (RESULTS: the pull rank is only read here, after the readings). */
export type RealResultsPromo = {
  key: string;
  product: string;
  bucket: "fe" | "be";
  hasMailMonth: boolean;
  traits: Record<string, number>;
  /** The measured same-list pull rank (promo_pulls current, source reporting or testbed). */
  pullRank: number;
  experiment: FixedWeightReadings;
  yardstick: FixedWeightReadings;
};

export type RealResultsSide = { r: number | null; low: number | null; high: number | null };

export type RealResultsMatch = {
  /** Promos in the sample with a measured same-list pull. */
  n: number;
  /** Spearman of the run's fixed-weight scores with the actual pull rank, and its 90% bootstrap range. */
  experiment: RealResultsSide;
  /** The same for the production reader's stored answers on the same promos. */
  yardstick: RealResultsSide;
  /** False below REAL_RESULTS_MIN_N promos: shown greyed out. */
  enough: boolean;
  modelVersion: string;
};

const num0 = (v: Answer) => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : 0;
};

/**
 * One promo's production score with the artifact's FIXED weights (no refit): scorePromo, exactly as the live pipeline
 * scores a promo, fed this side's answers. Returns the weighted final score.
 */
export function fixedWeightScore(promo: Pick<RealResultsPromo, "product" | "bucket" | "hasMailMonth" | "traits">, readings: FixedWeightReadings, art: PromoModelArtifact): number {
  const op = readings.opening;
  return scorePromo(
    {
      bucket: promo.bucket, product: promo.product, fullReading: readings.r1, secondReading: readings.r2, traits: promo.traits, h2h: readings.h2h, hasMailMonth: promo.hasMailMonth,
      openingReading: {
        new: num0(op.new), one: num0(op.one), hook: num0(op.hook), spec: num0(op.spec), event: num0(op.event), emo: num0(op.emo), cred: num0(op.cred), big: num0(op.big), topic: num0(op.topic),
        type: String(op.type ?? ""), fmt: String(op.fmt ?? ""), gut: num0(op.gut),
      },
    },
    art,
  ).final;
}

/**
 * How well the screened promos' fixed-weight scores put them in the order they really sold, for the run's answers and
 * for the production reader's stored answers (the yardstick), each with a 90% bootstrap range. Rough: a screening
 * sample is small and its promos helped train the model.
 */
export function realResultsMatch(promos: readonly RealResultsPromo[], art: PromoModelArtifact, options: { samples?: number; seed?: number } = {}): RealResultsMatch {
  const actual = promos.map((p) => p.pullRank);
  const side = (pick: "experiment" | "yardstick"): RealResultsSide => {
    const scores = promos.map((p) => fixedWeightScore(p, p[pick], art));
    return { r: spearman(scores, actual), ...bootstrapSpearman(scores, actual, { level: 0.9, ...options }) };
  };
  return { n: promos.length, experiment: side("experiment"), yardstick: side("yardstick"), enough: promos.length >= REAL_RESULTS_MIN_N, modelVersion: art.version };
}
