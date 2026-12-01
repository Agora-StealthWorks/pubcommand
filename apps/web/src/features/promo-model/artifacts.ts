/**
 * The fitted Promo Model v1 files, loaded once on first use (they are large).
 *
 * - v1.json: the fitted model (no per-promo results).
 * - training-corpus.json: RESULTS. Only `trainingGroupRows()` reads it, and it hands out key, product, bucket,
 *   launch month and excerpt only, never pullRank (see h2h-group.ts).
 * - top-third.json: results-derived factor medians, for the staff-facing "gaps" filter only.
 */
import type { PromoModelArtifact } from "../../../../../modules/promo-studio/model";
import type { CorpusPromo } from "./h2h-group";

let model: Promise<PromoModelArtifact> | null = null;
let corpus: Promise<CorpusPromo[]> | null = null;
let topThird: Promise<TopThird> | null = null;

export type TopThird = {
  minProductPromos: number;
  byProduct: Record<string, { n: number; top: number; levels: Record<string, number> }>;
  byBucket: Record<string, { n: number; top: number; levels: Record<string, number> }>;
};

export function loadModelArtifact(): Promise<PromoModelArtifact> {
  model ??= import("../../../../../modules/promo-studio/model/artifacts/v1.json").then((m) => (m.default ?? m) as unknown as PromoModelArtifact);
  return model;
}

/** The training promos for head-to-head groups: picked field by field, so pullRank never leaves this function. */
export function trainingGroupRows(): Promise<CorpusPromo[]> {
  corpus ??= import("../../../../../modules/promo-studio/model/artifacts/training-corpus.json").then((m) => {
    const rows = ((m.default ?? m) as unknown as { promos: Record<string, unknown>[] }).promos;
    return rows.map((r) => ({ key: String(r.key ?? ""), product: String(r.product ?? ""), bucket: String(r.bucket ?? ""), launchMonth: String(r.launchMonth ?? ""), excerpt: String(r.excerpt ?? "") }));
  });
  return corpus;
}

export function loadTopThird(): Promise<TopThird> {
  topThird ??= import("../../../../../modules/promo-studio/model/artifacts/top-third.json").then((m) => (m.default ?? m) as unknown as TopThird);
  return topThird;
}

/** Median levels of the product's top-third training promos (bucket-wide when the product has too few). */
export function topThirdLevels(t: TopThird, product: string | null, bucket: "fe" | "be"): Record<string, number> {
  return (product && t.byProduct[`${product}:${bucket}`]?.levels) || t.byBucket[bucket]?.levels || {};
}
