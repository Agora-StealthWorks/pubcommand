/**
 * Promo Model v1 (prediction). Pure functions; the fitted artifact is
 * `./artifacts/v1.json` (import it where needed; it is ~0.8 MB). See README.md in promo-studio.
 */
export { cleanCopy, leakTokens, metadataTokens, stripTokens } from "./clean";
export type { CleanedCopy } from "./clean";
export { bookTraits, lessons } from "./traits";
export type { Bucket, Traits } from "./traits";
export { averageRuns, forestPredict, percentile, ridgePredict, scorePromo } from "./score";
export type { Answer, Band, OpeningReading, PartName, PromoModelArtifact, ScoreInput, ScoreResult } from "./score";
