/**
 * The fitted Promo Model files, loaded once on first use (they are large). docs/PROMO-MODEL.md, "Versions".
 *
 * - v1.json: the first model (no per-promo results). Every prediction made before v1.2 says model v1 and stays frozen.
 * - v1.1.json: v1 refitted on the production API reader's answers (Claude Opus 5.5 through readers/buildBlindRequest)
 *   instead of the stored testbed readings. A tested candidate, never shipped; see
 *   tools/promo-model/reader-compare/RESULTS.md Part 3.
 * - v1.2.json: v1 refitted without the 16 counted traits that measure how a transcript was typed (droppedTraits),
 *   with its five-period test in `validation`. Production loads this one (PRODUCTION_MODEL_VERSION) for new scoring.
 * - training-corpus.json: RESULTS. Only `trainingGroupRows()` reads it, and it hands out key, product, bucket,
 *   launch month and excerpt only, never pullRank (see h2h-group.ts).
 * - top-third.json: results-derived factor medians, for the staff-facing "gaps" filter only.
 */
import type { PromoModelArtifact } from "../../../../../modules/promo-studio/model";
import type { CorpusPromo } from "./h2h-group";

const models = new Map<ModelVersion, Promise<PromoModelArtifact>>();
let corpus: Promise<CorpusPromo[]> | null = null;
let topThird: Promise<TopThird> | null = null;

export type TopThird = {
  minProductPromos: number;
  byProduct: Record<string, { n: number; top: number; levels: Record<string, number> }>;
  byBucket: Record<string, { n: number; top: number; levels: Record<string, number> }>;
};

/** The fitted model versions that can be loaded. Each import is a literal path so the bundler includes the file. */
const ARTIFACTS = {
  v1: () => import("../../../../../modules/promo-studio/model/artifacts/v1.json"),
  "v1.1": () => import("../../../../../modules/promo-studio/model/artifacts/v1.1.json"),
  "v1.2": () => import("../../../../../modules/promo-studio/model/artifacts/v1.2.json"),
} as const;

export type ModelVersion = keyof typeof ARTIFACTS;
export const MODEL_VERSIONS = Object.keys(ARTIFACTS) as ModelVersion[];
/**
 * The version production scores with. Changing it changes every new prediction's modelVersion (existing predictions
 * keep theirs), and on the next boot ensureModelVersions() makes it the production row in promo_model_versions.
 */
export const PRODUCTION_MODEL_VERSION: ModelVersion = "v1.2";

/** Counted traits each version reads (its artifact's part d features; artifacts.test.ts checks it), for page text. */
export const COUNTED_TRAITS: Readonly<Record<string, number>> = { v1: 74, "v1.1": 74, "v1.2": 58 };

export function isModelVersion(value: unknown): value is ModelVersion {
  return typeof value === "string" && Object.hasOwn(ARTIFACTS, value);
}

/** A fitted model, loaded once per version. Without a version: the production version. */
export function loadModelArtifact(version: ModelVersion = PRODUCTION_MODEL_VERSION): Promise<PromoModelArtifact> {
  if (!isModelVersion(version)) return Promise.reject(new Error(`Unknown promo model version "${String(version)}".`));
  let model = models.get(version);
  if (!model) {
    model = ARTIFACTS[version]().then((m) => {
      const art = ((m as { default?: unknown }).default ?? m) as unknown as PromoModelArtifact;
      if (art.version !== version) throw new Error(`Promo model file for ${version} says it is ${art.version}.`);
      return art;
    });
    models.set(version, model);
  }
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
