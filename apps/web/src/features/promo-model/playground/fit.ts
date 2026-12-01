/**
 * The Promo Model fit, ported from tools/promo-model/common.py and reproduce.py, for the reader playground's
 * five-period test. Pure: no AI, no database.
 *
 * - `ridgeCV`: StandardScaler + RidgeCV(alphas = 10^0 … 10^4, 9 values), alpha picked by exact leave-one-out error
 *   (the hat matrix of the ridge with an unpenalised intercept, as scikit-learn's efficient LOO does).
 * - `randomForest`: 500 regression trees, bootstrap samples, min 4 promos per leaf, a third of the features tried per
 *   split, squared error; seeded, so the same data gives the same forest. (Not bit-identical to scikit-learn's random
 *   numbers; the five-period test is checked against the Python numbers in fit.test.ts.)
 * - `productAverage`: the past product mean shrunk to the overall mean with k = 3.
 * - `fitPh`: least squares of the result on the leave-one-out product mean and the head-to-head score.
 * - `fiveCutBacktest`: for each of the five dates, fit every part on the promos launched before it and score the ones
 *   from it on; copy = sum of the four parts' ranks, final = copy + 2 × rank(product average) + 2 × rank(ph)
 *   (the weights come from the model artifact). Spearman per cut, then the mean over the five cuts.
 */
import { ranks, seeded, spearman } from "./stats";

export const CUTS = ["2025-01", "2025-07", "2025-10", "2026-01", "2026-04"] as const;
export const ALPHAS = Array.from({ length: 9 }, (_, i) => 10 ** (i * 0.5));
export const FOREST = { trees: 500, minLeaf: 4, maxFeatures: 0.33 } as const;
/** A front-end or back-end subset counts in a cut only with at least this many test promos (reproduce.py). */
export const MIN_SUBSET = 12;

type Matrix = number[][];
export type Predictor = { predict: (rows: Matrix) => number[] };

// ---------------------------------------------------------------------------------------------------------
// Linear algebra (small, dense)

/** Inverse of a square matrix by Gauss-Jordan with partial pivoting. */
export function invert(m: Matrix): Matrix {
  const n = m.length;
  const a = m.map((row, i) => [...row, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))]);
  for (let c = 0; c < n; c += 1) {
    let pivot = c;
    for (let r = c + 1; r < n; r += 1) if (Math.abs(a[r]![c]!) > Math.abs(a[pivot]![c]!)) pivot = r;
    [a[c], a[pivot]] = [a[pivot]!, a[c]!];
    const p = a[c]![c]!;
    if (Math.abs(p) < 1e-12) throw new Error("singular matrix");
    for (let j = 0; j < 2 * n; j += 1) a[c]![j]! /= p;
    for (let r = 0; r < n; r += 1) {
      if (r === c) continue;
      const f = a[r]![c]!;
      if (f) for (let j = 0; j < 2 * n; j += 1) a[r]![j]! -= f * a[c]![j]!;
    }
  }
  return a.map((row) => row.slice(n));
}

/** Least squares with an unpenalised intercept and penalty `alpha` on the other coefficients. */
function penalisedFit(Z: Matrix, y: readonly number[], alpha: number): { coef: number[]; inv: Matrix } {
  const p = Z[0]!.length;
  const A: Matrix = Array.from({ length: p }, () => new Array<number>(p).fill(0));
  const b = new Array<number>(p).fill(0);
  for (let i = 0; i < Z.length; i += 1) {
    const z = Z[i]!;
    for (let j = 0; j < p; j += 1) {
      b[j]! += z[j]! * y[i]!;
      for (let k = j; k < p; k += 1) A[j]![k]! += z[j]! * z[k]!;
    }
  }
  for (let j = 0; j < p; j += 1) for (let k = 0; k < j; k += 1) A[j]![k] = A[k]![j]!;
  for (let j = 1; j < p; j += 1) A[j]![j]! += alpha;
  const inv = invert(A);
  return { coef: inv.map((row) => row.reduce((s, v, k) => s + v * b[k]!, 0)), inv };
}

// ---------------------------------------------------------------------------------------------------------
// Ridge

/** StandardScaler (population standard deviation; a constant column keeps scale 1) + RidgeCV. */
export function ridgeCV(X: Matrix, y: readonly number[], alphas: readonly number[] = ALPHAS): Predictor & { alpha: number } {
  const n = X.length, p = X[0]!.length;
  const mean = Array.from({ length: p }, (_, j) => X.reduce((s, r) => s + r[j]!, 0) / n);
  const scale = Array.from({ length: p }, (_, j) => {
    const sd = Math.sqrt(X.reduce((s, r) => s + (r[j]! - mean[j]!) ** 2, 0) / n);
    return sd > 1e-12 ? sd : 1;
  });
  const z = (row: readonly number[]) => [1, ...row.map((v, j) => (v - mean[j]!) / scale[j]!)];
  const Z = X.map(z);
  let best: { alpha: number; coef: number[]; err: number } | null = null;
  for (const alpha of alphas) {
    const { coef, inv } = penalisedFit(Z, y, alpha);
    let err = 0;
    for (let i = 0; i < n; i += 1) {
      const zi = Z[i]!;
      let fit = 0, h = 0;
      for (let j = 0; j <= p; j += 1) {
        fit += zi[j]! * coef[j]!;
        let s = 0;
        for (let k = 0; k <= p; k += 1) s += inv[j]![k]! * zi[k]!;
        h += zi[j]! * s;
      }
      const e = (y[i]! - fit) / (1 - h);
      err += e * e;
    }
    if (!best || err < best.err - 1e-12) best = { alpha, coef, err };
  }
  const coef = best!.coef;
  return { alpha: best!.alpha, predict: (rows) => rows.map((r) => z(r).reduce((s, v, j) => s + v * coef[j]!, 0)) };
}

/** Ordinary least squares with an intercept. */
export function linearRegression(X: Matrix, y: readonly number[]): Predictor {
  const { coef } = penalisedFit(X.map((r) => [1, ...r]), y, 0);
  return { predict: (rows) => rows.map((r) => coef[0]! + r.reduce((s, v, j) => s + v * coef[j + 1]!, 0)) };
}

// ---------------------------------------------------------------------------------------------------------
// Random forest

type Node = { feature: number; threshold: number; left: number; right: number; value: number };

function growTree(X: Matrix, y: readonly number[], weight: readonly number[], samples: number[], rand: () => number, maxFeatures: number, minLeaf: number): Node[] {
  const nodes: Node[] = [];
  const p = X[0]!.length;
  const build = (idx: number[]): number => {
    let wSum = 0, ySum = 0;
    for (const i of idx) {
      wSum += weight[i]!;
      ySum += weight[i]! * y[i]!;
    }
    const at = nodes.length;
    nodes.push({ feature: -1, threshold: 0, left: -1, right: -1, value: ySum / wSum });
    if (idx.length < 2 * minLeaf) return at;
    let best: { gain: number; feature: number; threshold: number; split: number; order: number[] } | null = null;
    // A random third of the features, drawn without replacement; constant ones do not count towards it.
    const features = Array.from({ length: p }, (_, j) => j);
    let tried = 0;
    for (let f = 0; f < p && tried < maxFeatures; f += 1) {
      const j = f + Math.floor(rand() * (p - f));
      [features[f], features[j]] = [features[j]!, features[f]!];
      const feat = features[f]!;
      const order = [...idx].sort((a, b) => X[a]![feat]! - X[b]![feat]!);
      if (X[order[0]!]![feat]! === X[order[order.length - 1]!]![feat]!) continue;
      tried += 1;
      let lw = 0, ls = 0;
      for (let k = 0; k < order.length - 1; k += 1) {
        const i = order[k]!;
        lw += weight[i]!;
        ls += weight[i]! * y[i]!;
        const left = k + 1;
        if (left < minLeaf || order.length - left < minLeaf) continue;
        const v = X[i]![feat]!, next = X[order[k + 1]!]![feat]!;
        if (v === next) continue;
        const rw = wSum - lw, rs = ySum - ls;
        // Maximising this is minimising the children's weighted squared error.
        const gain = (ls * ls) / lw + (rs * rs) / rw;
        if (!best || gain > best.gain + 1e-12) best = { gain, feature: feat, threshold: (v + next) / 2, split: left, order };
      }
    }
    if (!best || best.gain <= (ySum * ySum) / wSum + 1e-12) return at;
    const leftIdx = best.order.slice(0, best.split), rightIdx = best.order.slice(best.split);
    const node = nodes[at]!;
    node.feature = best.feature;
    node.threshold = best.threshold;
    node.left = build(leftIdx);
    node.right = build(rightIdx);
    return at;
  };
  build(samples);
  return nodes;
}

export function randomForest(X: Matrix, y: readonly number[], options: { trees?: number; minLeaf?: number; maxFeatures?: number; seed?: number } = {}): Predictor {
  const n = X.length, p = X[0]!.length;
  const rand = seeded(options.seed ?? 1);
  const maxFeatures = Math.max(1, Math.floor((options.maxFeatures ?? FOREST.maxFeatures) * p));
  const trees: Node[][] = [];
  for (let t = 0; t < (options.trees ?? FOREST.trees); t += 1) {
    const weight = new Array<number>(n).fill(0);
    for (let k = 0; k < n; k += 1) weight[Math.floor(rand() * n)]! += 1;
    const samples = weight.flatMap((w, i) => (w > 0 ? [i] : []));
    trees.push(growTree(X, y, weight, samples, rand, maxFeatures, options.minLeaf ?? FOREST.minLeaf));
  }
  return {
    predict: (rows) =>
      rows.map((r) => {
        let sum = 0;
        for (const tree of trees) {
          let node = tree[0]!;
          while (node.feature >= 0) node = tree[r[node.feature]! <= node.threshold ? node.left : node.right]!;
          sum += node.value;
        }
        return sum / trees.length;
      }),
  };
}

// ---------------------------------------------------------------------------------------------------------
// Product average, head-to-head and the five-period test

/** Past product mean of the training promos, shrunk to their overall mean with k = 3. */
export function productAverage(trainY: readonly number[], trainProd: readonly string[], testProd: readonly string[], k = 3): number[] {
  const gm = trainY.reduce((s, v) => s + v, 0) / trainY.length;
  const sum = new Map<string, number>(), count = new Map<string, number>();
  trainProd.forEach((p, i) => {
    sum.set(p, (sum.get(p) ?? 0) + trainY[i]!);
    count.set(p, (count.get(p) ?? 0) + 1);
  });
  return testProd.map((p) => ((sum.get(p) ?? 0) + k * gm) / ((count.get(p) ?? 0) + k));
}

/** The training side's product mean for fitting ph: the mean of the OTHER training promos of the product (else the overall mean). */
export function looProductMean(trainY: readonly number[], trainProd: readonly string[]): number[] {
  const gm = trainY.reduce((s, v) => s + v, 0) / trainY.length;
  const sum = new Map<string, number>(), count = new Map<string, number>();
  trainProd.forEach((p, i) => {
    sum.set(p, (sum.get(p) ?? 0) + trainY[i]!);
    count.set(p, (count.get(p) ?? 0) + 1);
  });
  return trainProd.map((p, i) => ((count.get(p) ?? 0) > 1 ? (sum.get(p)! - trainY[i]!) / (count.get(p)! - 1) : gm));
}

export type BacktestRow = {
  key: string;
  /** "YYYY-MM": the launch month. */
  month: string;
  y: number;
  backEnd: boolean;
  product: string;
  /** Head-to-head score, centred (0 when the promo had no group). */
  hc: number;
  /** Feature rows of the four copy parts: full reading (ridge), second reading (ridge), opening (forest), traits (forest). */
  a: number[];
  b: number[];
  c: number[];
  d: number[];
};

export const BACKTEST_PARTS = ["full", "second", "opening", "traits", "copy", "productAverage", "headToHead", "final"] as const;
export type BacktestPart = (typeof BACKTEST_PARTS)[number];
export type PartResult = { mean: number | null; fe: number | null; be: number | null; perCut: (number | null)[] };
export type Backtest = { cuts: string[]; testSizes: number[]; parts: Record<BacktestPart, PartResult> };
export type Weights = { a: number; b: number; c: number; d: number; productAverage: number; ph: number };

const meanOf = (v: readonly (number | null)[]) => {
  const ok = v.filter((x): x is number => x !== null && Number.isFinite(x));
  return ok.length ? ok.reduce((s, x) => s + x, 0) / ok.length : null;
};
/** Spearman, null when the scores have no spread (reproduce.py `sp`). */
const sp = (x: readonly number[], y: readonly number[]) => (new Set(x.map((v) => v.toFixed(6))).size > 1 ? spearman(x, y) : null);

/** The five-period test of one set of readings (rows in any order). `seed` fixes the forests. */
export function fiveCutBacktest(rows: readonly BacktestRow[], weights: Weights, options: { seed?: number; trees?: number } = {}): Backtest {
  const perCut = Object.fromEntries(BACKTEST_PARTS.map((p) => [p, [] as (number | null)[]])) as Record<BacktestPart, (number | null)[]>;
  const sub = Object.fromEntries(BACKTEST_PARTS.map((p) => [p, { fe: [] as (number | null)[], be: [] as (number | null)[] }])) as Record<BacktestPart, { fe: (number | null)[]; be: (number | null)[] }>;
  const testSizes: number[] = [];
  CUTS.forEach((cut, ci) => {
    const tr = rows.filter((r) => r.month < cut), te = rows.filter((r) => r.month >= cut);
    testSizes.push(te.length);
    if (tr.length < 10 || te.length < 3) {
      for (const p of BACKTEST_PARTS) perCut[p].push(null);
      return;
    }
    const ytr = tr.map((r) => r.y), yte = te.map((r) => r.y);
    const seed = (options.seed ?? 1) * 1000 + ci * 10;
    const pa = ridgeCV(tr.map((r) => r.a), ytr).predict(te.map((r) => r.a));
    const pb2 = ridgeCV(tr.map((r) => r.b), ytr).predict(te.map((r) => r.b));
    const pc = randomForest(tr.map((r) => r.c), ytr, { seed: seed + 1, trees: options.trees }).predict(te.map((r) => r.c));
    const pd = randomForest(tr.map((r) => r.d), ytr, { seed: seed + 2, trees: options.trees }).predict(te.map((r) => r.d));
    const pavg = productAverage(ytr, tr.map((r) => r.product), te.map((r) => r.product));
    const ph = linearRegression(looProductMean(ytr, tr.map((r) => r.product)).map((m, i) => [m, tr[i]!.hc]), ytr).predict(pavg.map((m, i) => [m, te[i]!.hc]));
    const rk = ranks;
    const [ra, rb, rc, rd, rp, rh] = [rk(pa), rk(pb2), rk(pc), rk(pd), rk(pavg), rk(ph)];
    const copy = te.map((_, i) => weights.a * ra[i]! + weights.b * rb[i]! + weights.c * rc[i]! + weights.d * rd[i]!);
    const final = copy.map((v, i) => v + weights.productAverage * rp[i]! + weights.ph * rh[i]!);
    const scores: Record<BacktestPart, number[]> = { full: pa, second: pb2, opening: pc, traits: pd, copy, productAverage: pavg, headToHead: ph, final };
    for (const p of BACKTEST_PARTS) {
      perCut[p].push(sp(scores[p], yte));
      for (const [bucket, backEnd] of [["fe", false], ["be", true]] as const) {
        const idx = te.map((r, i) => (r.backEnd === backEnd ? i : -1)).filter((i) => i >= 0);
        if (idx.length >= MIN_SUBSET) sub[p][bucket].push(sp(idx.map((i) => scores[p][i]!), idx.map((i) => yte[i]!)));
      }
    }
  });
  const parts = Object.fromEntries(BACKTEST_PARTS.map((p) => [p, { mean: meanOf(perCut[p]), fe: meanOf(sub[p].fe), be: meanOf(sub[p].be), perCut: perCut[p] }])) as Record<BacktestPart, PartResult>;
  return { cuts: [...CUTS], testSizes, parts };
}
