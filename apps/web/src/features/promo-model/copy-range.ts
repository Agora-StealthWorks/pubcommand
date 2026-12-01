/**
 * The likely range of a copy-only prediction (a product with too few earlier promos, so the model scores the copy
 * alone: its weakest case). Shown on the promo record instead of a bare percentile, so an "87th percentile" does not
 * look more certain than it is.
 *
 * Method (docs/PROMO-MODEL.md, "Copy-only predictions: the likely range"): copy-range-<version>.json holds, for every training
 * promo of the bucket, its OUT-OF-FOLD copy-only predicted percentile (10-fold, the split the model's reference
 * distributions use) and its actual same-list pull rank (tools/promo-model/export_copy_range.py). For a new prediction we
 * take the 20 training promos whose out-of-fold copy prediction was closest to this one and show the middle two-thirds of
 * where they actually landed (the 1/6 and 5/6 quantiles of their pull ranks). It is an honest error band: it can be
 * wide, and it need not be centred on the prediction.
 *
 * Each model version has its own pairs (its own copy part: v1.2 leaves out the formatting traits), and a prediction
 * uses the pairs of the version it was made with. A version with no pairs file shows no range.
 *
 * Results-derived: staff display only. Never import this from the readers folder.
 */
import v1 from "./copy-range-v1.json";
import v12 from "./copy-range-v1.2.json";

type Pairs = [number, number][];
type RangeData = { modelVersion: string; neighbours: number; quantiles: [number, number]; fe: Pairs; be: Pairs };

const BY_VERSION: Record<string, RangeData> = Object.fromEntries([v1, v12].map((d) => [(d as unknown as RangeData).modelVersion, d as unknown as RangeData]));

/** The model versions with range data. */
export const COPY_RANGE_MODEL_VERSIONS = Object.keys(BY_VERSION);

/** The range data for a model version (null when that version has none). */
export function copyRangeData(modelVersion: string): RangeData | null {
  return BY_VERSION[modelVersion] ?? null;
}

/** numpy.quantile (linear) of sorted values. */
function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return NaN;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}

/**
 * Where promos scored like this one actually landed: { low, high } pull ranks (0..1) and how many training promos it
 * rests on. `percentile` is the copy-only prediction's percentile (0..1) within its bucket; `modelVersion` is the
 * prediction's own model version. Null when that version has no range data.
 */
export function copyOnlyRange(percentile: number, bucket: "front_end" | "back_end", modelVersion: string, pairs?: Pairs): { low: number; high: number; n: number } | null {
  const data = copyRangeData(modelVersion) ?? (pairs ? BY_VERSION.v1! : null);
  if (!data) return null;
  const all = pairs ?? (bucket === "back_end" ? data.be : data.fe);
  const k = data.neighbours;
  if (!Number.isFinite(percentile) || all.length === 0) return null;
  const p = percentile > 1 ? percentile / 100 : percentile;
  const nearest = all
    .map((pair, i) => ({ pair, i, d: Math.abs(pair[0] - p) }))
    .sort((a, b) => a.d - b.d || a.i - b.i)
    .slice(0, Math.min(k, all.length))
    .map((x) => x.pair[1])
    .sort((a, b) => a - b);
  const [qLow, qHigh] = data.quantiles;
  return { low: quantile(nearest, qLow), high: quantile(nearest, qHigh), n: nearest.length };
}
