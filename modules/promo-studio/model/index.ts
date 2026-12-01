/**
 * Promo Model (prediction). Pure functions; the fitted artifacts are
 * `./artifacts/<version>.json` (v1, v1.1, v1.2; import where needed, ~0.8 MB each). See README.md in promo-studio.
 */
export { cleanCopy, leakTokens, metadataTokens, stripTokens } from "./clean";
export type { CleanedCopy } from "./clean";
export { bookTraits, lessons } from "./traits";
export type { Bucket, Traits } from "./traits";
export { averageRuns, forestPredict, percentile, ridgePredict, scorePromo } from "./score";
export type { Answer, Band, BacktestMeans, ModelValidation, OpeningReading, PartName, PromoModelArtifact, ScoreInput, ScoreResult } from "./score";
