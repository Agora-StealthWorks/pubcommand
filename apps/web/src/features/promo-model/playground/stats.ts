/**
 * Reader playground statistics: Spearman correlation, a seeded random sample of promos, and the paired bootstrap that
 * decides whether a run beats the baseline by more than noise. Pure.
 */

/** mulberry32: the same numbers for the same seed, everywhere. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** `n` items picked at random with `seed` (the same seed and n give the same promos). Sorted by the input order. */
export function pickSample<T>(items: readonly T[], n: number, seed: number): T[] {
  const rand = seeded(seed);
  const idx = items.map((_, i) => i);
  for (let i = idx.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [idx[i], idx[j]] = [idx[j]!, idx[i]!];
  }
  return idx.slice(0, Math.max(0, Math.min(n, items.length))).sort((a, b) => a - b).map((i) => items[i]!);
}

/** Ranks from 1, ties sharing their average rank. */
export function ranks(values: readonly number[]): number[] {
  const order = values.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]);
  const out = new Array<number>(values.length);
  for (let i = 0; i < order.length; ) {
    let j = i;
    while (j + 1 < order.length && order[j + 1]![0] === order[i]![0]) j += 1;
    const rank = (i + j) / 2 + 1;
    for (let k = i; k <= j; k += 1) out[order[k]![1]] = rank;
    i = j + 1;
  }
  return out;
}

/** Spearman correlation (Pearson on tie-averaged ranks). Null with fewer than 3 pairs or no spread. */
export function spearman(x: readonly number[], y: readonly number[]): number | null {
  if (x.length !== y.length || x.length < 3) return null;
  const rx = ranks(x), ry = ranks(y);
  const n = rx.length;
  const mx = rx.reduce((s, v) => s + v, 0) / n, my = ry.reduce((s, v) => s + v, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i += 1) {
    const dx = rx[i]! - mx, dy = ry[i]! - my;
    sxy += dx * dy;
    sxx += dx * dx;
    syy += dy * dy;
  }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : null;
}

/** The reader-compare noise line: a gap under 0.05 is noise (tools/promo-model/reader-compare/RESULTS.md). */
export const NOISE_LINE = 0.05;
export const BOOTSTRAP_SAMPLES = 2000;

export type Comparison = {
  n: number;
  experiment: number | null;
  baseline: number | null;
  /** experiment − baseline. */
  delta: number | null;
  /** Paired bootstrap 95% range of the delta (the same resampled promos for both). */
  low: number | null;
  high: number | null;
  /** Beats the baseline by more than noise: delta above the noise line AND the 95% range above zero. */
  winner: boolean;
};

/**
 * Compare a run's scores with the baseline's on the same promos against the actual result: Spearman of each, their
 * difference, and a paired bootstrap 95% range of the difference (2,000 resamples, seeded).
 */
export function compareToBaseline(experiment: readonly number[], baseline: readonly number[], actual: readonly number[], options: { samples?: number; seed?: number } = {}): Comparison {
  const n = actual.length;
  const e = spearman(experiment, actual), b = spearman(baseline, actual);
  const delta = e === null || b === null ? null : e - b;
  let low: number | null = null, high: number | null = null;
  if (delta !== null && n >= 10) {
    const rand = seeded(options.seed ?? 20261201);
    const deltas: number[] = [];
    for (let s = 0; s < (options.samples ?? BOOTSTRAP_SAMPLES); s += 1) {
      const xe: number[] = [], xb: number[] = [], ya: number[] = [];
      for (let i = 0; i < n; i += 1) {
        const k = Math.floor(rand() * n);
        xe.push(experiment[k]!);
        xb.push(baseline[k]!);
        ya.push(actual[k]!);
      }
      const re = spearman(xe, ya), rb = spearman(xb, ya);
      if (re !== null && rb !== null) deltas.push(re - rb);
    }
    deltas.sort((a, c) => a - c);
    if (deltas.length) {
      low = deltas[Math.floor(0.025 * (deltas.length - 1))]!;
      high = deltas[Math.ceil(0.975 * (deltas.length - 1))]!;
    }
  }
  return { n, experiment: e, baseline: b, delta, low, high, winner: delta !== null && delta > NOISE_LINE && low !== null && low > 0 };
}

/**
 * A bootstrap interval of one Spearman correlation: resample the pairs with replacement (seeded, so the same data gives
 * the same range), take Spearman of each resample, and return the middle `level` share (default 90%: the 5th to the
 * 95th percentile). Null bounds with fewer than 3 pairs or when no resample has spread.
 */
export function bootstrapSpearman(x: readonly number[], y: readonly number[], options: { level?: number; samples?: number; seed?: number } = {}): { low: number | null; high: number | null } {
  const n = Math.min(x.length, y.length);
  if (x.length !== y.length || n < 3) return { low: null, high: null };
  const level = options.level ?? 0.9;
  const rand = seeded(options.seed ?? 20261201);
  const rs: number[] = [];
  for (let s = 0; s < (options.samples ?? BOOTSTRAP_SAMPLES); s += 1) {
    const xs: number[] = [], ys: number[] = [];
    for (let i = 0; i < n; i += 1) {
      const k = Math.floor(rand() * n);
      xs.push(x[k]!);
      ys.push(y[k]!);
    }
    const r = spearman(xs, ys);
    if (r !== null) rs.push(r);
  }
  if (!rs.length) return { low: null, high: null };
  rs.sort((a, b) => a - b);
  const tail = (1 - level) / 2;
  return { low: rs[Math.floor(tail * (rs.length - 1))]!, high: rs[Math.ceil((1 - tail) * (rs.length - 1))]! };
}
