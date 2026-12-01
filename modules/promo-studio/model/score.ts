/**
 * Promo Model v1: score ONE promo from its blind readings, its counted traits, its product's past
 * results and an optional head-to-head ranking. Pure function over the JSON artifact fitted by
 * tools/promo-model/export_v1.py (MODEL_SPEC sections 4 to 7). No AI, no database, no network:
 * the readers only answer questions; this code computes the score.
 *
 *   copy  = pct(4a) + pct(4b) + pct(4c) + pct(4d)
 *   final = copy + 2 * pct(product average) + 2 * pct(ph)        ph = product mean + head-to-head
 *
 * Each part becomes a percentile against the stored training predictions of the promo's bucket.
 * Fallback: a product with fewer than `copyOnlyBelowProductCount` past promos gets copy only.
 *
 * Every version (v1, v1.1, v1.2) is scored by this one function: each part reads only the features its artifact
 * names, so a version fitted without some counted traits (v1.2's `droppedTraits`) ignores them with no special case.
 */
import type { Bucket } from "./traits";

export type PartName = "a" | "b" | "v3" | "c" | "d" | "productAverage" | "ph";
export type Band = "low" | "middle" | "high";
type Pair = [number, number];

type Ridge = { type: "ridge"; features: string[]; mean: number[]; scale: number[]; coef: number[]; intercept: number; alpha: number };
type Tree = { f: number[]; t: number[]; l: number[]; r: number[]; v: number[] };
type Forest = { type: "forest"; features: string[]; trees: Tree[] };

/** Means over the five cuts (Spearman with pull_rank) of the final score, the copy score and each part. */
export type BacktestMeans = Record<"final" | "copy" | "copyV3" | "productAverage" | "ph" | "a" | "b" | "c" | "d", number>;

/** The five-period test of a version exactly as exported (tools/promo-model/export_v1.py, common.backtest). */
export type ModelValidation = {
  method: string;
  cuts: string[];
  testSizes: number[];
  nTraits: number;
  droppedTraits: string[];
  mean: BacktestMeans;
  frontEnd: BacktestMeans;
  backEnd: BacktestMeans;
  perCut: Record<keyof BacktestMeans, number[]>;
  /** v1 on the same test, for comparison. */
  baseline: { version: string; mean: BacktestMeans; frontEnd: BacktestMeans; backEnd: BacktestMeans };
  /** The same test over several forest seeds, to show what is noise. */
  seeds: { n: number; finalDiffBySeed: number[]; [key: string]: unknown };
};

export type PromoModelArtifact = {
  model: string;
  version: string;
  /** Counted traits (4d) this version was fitted without. Part d's `features` does not name them, so they are ignored. */
  droppedTraits?: string[];
  droppedTraitsReason?: string;
  validation?: ModelValidation;
  parts: {
    a: Ridge & { onehot: { name: string; field: string; level: string }[]; impute: Record<string, number> };
    b: Ridge & { impute: Record<string, number>; timelinessFields: string[]; timelinessMeans: Record<string, number> };
    v3: Ridge;
    c: Forest;
    d: Forest;
  };
  productAverage: { k: number; overallMean: number; products: Record<string, { sum: number; count: number }> };
  ph: { interceptValue: number; coefProductMean: number; coefHc: number };
  weights: { a: number; b: number; c: number; d: number; productAverage: number; ph: number };
  copyOnlyBelowProductCount: number;
  distributions: Record<Bucket, Record<PartName | "copy" | "copyV3" | "final", number[]>>;
  bands: Record<Bucket, { final: Pair; copy: Pair; copyV3: Pair }>;
};

export type Answer = number | string | null | undefined;

/** Opening reading (4c): first ~170 words. Scores 0-3, overall (`gut`) 1-10. */
export type OpeningReading = {
  new: number; one: number; hook: number; spec: number; event: number; emo: number; cred: number; big: number; topic: number;
  /** Lead type: letter (O P R S C T) or name (offer, promise, problem_solution, secret, proclamation, story). */
  type: string;
  /** Format: letter (L V E X) or name (letter, video, interview, event, not_a_lead). */
  fmt: string;
  gut: number;
};

export type ScoreInput = {
  bucket: Bucket;
  /** First three characters of the creative key (`TPU`, `AWN`). */
  product: string;
  /** RUBRIC.md answers, keyed as in the rubric (numbers; `kind`, `format`, `lead_type`, `emotion` as strings). */
  fullReading: Record<string, Answer>;
  /** RUBRIC2.md answers (`x_*`, `t_*`, `timely`, `overall2`). */
  secondReading: Record<string, Answer>;
  openingReading: OpeningReading;
  /** `bookTraits(cleanedCopy, bucket)` from traits.ts. */
  traits: Record<string, number>;
  /** Where the judge ranked this promo among its product's promos (0 = best). Absent: hc = 0. */
  h2h?: { position: number; groupSize: number } | null;
  /** False when there is no mail month: the timeliness answers are replaced by training means. */
  hasMailMonth?: boolean;
  /** Results measured since the artifact was fitted, added to the product average. RESULTS: never send to readers. */
  extraPastPromos?: readonly { product: string; pullRank: number }[];
};

export type ScoreResult = {
  version: string;
  bucket: Bucket;
  mode: "full" | "copy_only";
  productCount: number;
  hc: number;
  raw: Record<PartName, number>;
  percentiles: Record<PartName, number>;
  /** Sum of the four copy-part percentiles (COPY v3b), 0-4. */
  copy: number;
  /** COPY v3 variant: one ridge over both readings + 4c + 4d, 0-3. Reported, not used in `final`. */
  copyV3: number;
  /** Weighted sum used for the band: copy + 2 pct(product average) + 2 pct(ph), or copy alone. */
  final: number;
  /** `final` as a percentile of the bucket's training promos (0-1). */
  finalPercentile: number;
  band: Band;
  /** Answers that were missing and filled from training values. */
  imputed: string[];
};

const LEAD_TYPES: Record<string, string> = { offer: "O", promise: "P", problem_solution: "R", secret: "S", proclamation: "C", story: "T" };
const FORMATS: Record<string, string> = { letter: "L", video: "V", interview: "V", video_or_interview: "V", event: "E", not_a_lead: "X" };
const OPENING_SCORES = ["new", "one", "hook", "spec", "event", "emo", "cred", "big", "topic"] as const;

const num = (v: Answer): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};

/** Mid-rank percentile of `v` in a sorted array: (below + equal / 2) / n. */
export function percentile(sorted: readonly number[], v: number): number {
  const bound = (strict: boolean) => {
    let lo = 0;
    let hi = sorted.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (strict ? sorted[mid]! < v : sorted[mid]! <= v) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  const below = bound(true);
  return (below + 0.5 * (bound(false) - below)) / sorted.length;
}

function vector(features: readonly string[], values: Map<string, number>, isBackend: number): number[] {
  return features.map((name) => {
    if (name.endsWith("*is_backend")) return (values.get(name.slice(0, -"*is_backend".length)) ?? NaN) * isBackend;
    if (name === "is_backend") return isBackend;
    const v = values.get(name);
    if (v === undefined) throw new Error(`promo model: no value for feature ${name}`);
    return v;
  });
}

export function ridgePredict(m: Ridge, x: readonly number[]): number {
  let y = m.intercept;
  for (let i = 0; i < x.length; i++) y += ((x[i]! - m.mean[i]!) / m.scale[i]!) * m.coef[i]!;
  return y;
}

/** scikit-learn RandomForestRegressor.predict: mean of trees; features compared as float32. */
export function forestPredict(m: Forest, x: readonly number[]): number {
  const x32 = x.map((v) => Math.fround(v));
  let sum = 0;
  for (const tree of m.trees) {
    let node = 0;
    while (tree.l[node] !== -1) node = x32[tree.f[node]!]! <= tree.t[node]! ? tree.l[node]! : tree.r[node]!;
    sum += tree.v[node]!;
  }
  return sum / m.trees.length;
}

const bandOf = (v: number, cut: Pair): Band => (v < cut[0] ? "low" : v < cut[1] ? "middle" : "high");

/** Average two (or more) runs of the same reading: numbers are averaged, categories come from the first run. */
export function averageRuns(runs: readonly Record<string, Answer>[]): Record<string, Answer> {
  const out: Record<string, Answer> = {};
  for (const key of new Set(runs.flatMap((r) => Object.keys(r)))) {
    const nums = runs.map((r) => num(r[key])).filter((v): v is number => v !== null);
    const first = runs.find((r) => r[key] !== undefined && r[key] !== null)?.[key];
    out[key] = typeof first === "string" && num(first) === null ? first : nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null;
  }
  return out;
}

export function scorePromo(input: ScoreInput, art: PromoModelArtifact): ScoreResult {
  const { parts } = art;
  const isBackend = input.bucket === "be" ? 1 : 0;
  const imputed: string[] = [];
  const fill = (values: Map<string, number>, record: Record<string, Answer>, defaults: Record<string, number>, label: string) => {
    for (const [field, def] of Object.entries(defaults)) {
      const v = num(record[field]);
      if (v === null) imputed.push(`${label}.${field}`);
      values.set(field, v ?? def);
    }
  };

  // 4a full reading
  const r1 = new Map<string, number>();
  fill(r1, input.fullReading, parts.a.impute, "fullReading");
  for (const o of parts.a.onehot) r1.set(o.name, String(input.fullReading[o.field] ?? "") === o.level ? 1 : 0);
  // 4b second reading; no mail month -> timeliness answers at their training means
  const r2 = new Map<string, number>();
  const second = { ...input.secondReading };
  if (input.hasMailMonth === false) {
    for (const f of parts.b.timelinessFields) second[f] = parts.b.timelinessMeans[f];
  }
  fill(r2, second, parts.b.impute, "secondReading");
  // 4c opening reading
  const op = input.openingReading;
  const type = LEAD_TYPES[op.type] ?? op.type;
  const fmt = FORMATS[op.fmt] ?? op.fmt;
  const r3 = new Map<string, number>();
  let sum9 = 0;
  for (const k of OPENING_SCORES) {
    r3.set(k, op[k]);
    sum9 += op[k];
  }
  r3.set("gut", op.gut).set("sum9", sum9);
  for (const t of "OPRSCT") r3.set(`type_${t}`, type === t ? 1 : 0);
  for (const t of "LVEX") r3.set(`fmt_${t}`, fmt === t ? 1 : 0);
  // 4d traits: bookTraits() counts every trait; only the ones the artifact's forest names are read (a version fitted
  // without some traits, like v1.2 without the formatting traits, simply does not list them).
  const r4 = new Map(Object.entries(input.traits));
  for (const dropped of art.droppedTraits ?? []) {
    if (parts.d.features.includes(dropped)) throw new Error(`promo model ${art.version}: dropped trait ${dropped} is still a feature`);
  }

  const both = new Map([...r1, ...r2]);
  const raw = {
    a: ridgePredict(parts.a, vector(parts.a.features, r1, isBackend)),
    b: ridgePredict(parts.b, vector(parts.b.features, r2, isBackend)),
    v3: ridgePredict(parts.v3, vector(parts.v3.features, both, isBackend)),
    c: forestPredict(parts.c, vector(parts.c.features, r3, isBackend)),
    d: forestPredict(parts.d, vector(parts.d.features, r4, isBackend)),
    productAverage: 0,
    ph: 0,
  };

  // product average: past pull_rank of the product, shrunk to the overall mean (k = 3)
  const pa = art.productAverage;
  const stored = pa.products[input.product] ?? { sum: 0, count: 0 };
  let sum = stored.sum;
  let count = stored.count;
  for (const p of input.extraPastPromos ?? []) {
    if (p.product === input.product && Number.isFinite(p.pullRank)) {
      sum += p.pullRank;
      count += 1;
    }
  }
  raw.productAverage = (sum + pa.k * pa.overallMean) / (count + pa.k);
  const g = input.h2h;
  const h = g && g.groupSize > 0 ? (g.groupSize > 1 ? 1 - g.position / (g.groupSize - 1) : 0.5) : null;
  const hc = h === null ? 0 : h - 0.5;
  raw.ph = art.ph.interceptValue + art.ph.coefProductMean * raw.productAverage + art.ph.coefHc * hc;

  const dist = art.distributions[input.bucket];
  const pct = Object.fromEntries((Object.keys(raw) as PartName[]).map((p) => [p, percentile(dist[p], raw[p])])) as Record<PartName, number>;
  const w = art.weights;
  const copy = w.a * pct.a + w.b * pct.b + w.c * pct.c + w.d * pct.d;
  const copyV3 = pct.v3 + w.c * pct.c + w.d * pct.d;
  const copyOnly = count < art.copyOnlyBelowProductCount;
  const final = copyOnly ? copy : copy + w.productAverage * pct.productAverage + w.ph * pct.ph;
  const finalPercentile = percentile(copyOnly ? dist.copy : dist.final, final);
  const band = bandOf(final, copyOnly ? art.bands[input.bucket].copy : art.bands[input.bucket].final);
  return {
    version: art.version, bucket: input.bucket, mode: copyOnly ? "copy_only" : "full", productCount: count, hc,
    raw, percentiles: pct, copy, copyV3, final, finalPercentile, band, imputed,
  };
}
