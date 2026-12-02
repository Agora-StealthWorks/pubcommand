import { DIRECTORY_TIER_LABELS, tierOfRank, type DirectoryPull } from "../promo-model/directory-core";
import { letterGrade, rankGrade } from "../promo-model/grades";
import type { CopyFactor, PromoPredictionView } from "../promo-model/view-types";
import type { PromoRegistryView } from "../promo-model/registry-links";
import { promoModelName } from "../promo-model/provenance";

/**
 * Promo Model v1 data as AI agents see it, shared by the Promo Analyzer insight tools (promo_search, promo_get,
 * promo_results, promo_best_performers) and promo_model_get. Percentiles and ranks are 0–100. Never money.
 */

/** 0..1 → 0–100 with one decimal. */
export const pct100 = (v: number | null | undefined) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v * 1000) / 10 : null);

/** The real-results tier label (Top 10% … Bottom 10%) of a same-list pull rank, or null with no result yet. */
export function tierLabelOfRank(rank: number | null | undefined): string | null {
  const tier = tierOfRank(rank);
  return tier ? DIRECTORY_TIER_LABELS[tier] : null;
}

/** The same-list result of a promo (current promo_pulls row): rank, tier, lists and the last sale day counted. */
export function pullJson(pull: DirectoryPull | null | undefined) {
  if (!pull) return null;
  return { same_list_pull_rank: pct100(pull.rank), grade: rankGrade(pull.rank), tier: tierLabelOfRank(pull.rank), bucket: pull.bucket, lists: pull.lists, measured: pull.measured };
}

/**
 * A stored prediction for agents: band, percentile, parts with details, pre_mail or backtest, late, the Promo Analyzer
 * model (`model_version`, `model_name`) and the LLMs per reading part (`llms`). Copy-only predictions carry
 * `likely_range` (where test promos the copy scored like this landed) and `confidence: "low"`.
 */
export function predictionJson(p: PromoPredictionView) {
  return {
    band: p.band,
    /** Letter grade (A+ … D) of the same prediction: easier to read, the model is unchanged. */
    grade: letterGrade(p.band, p.percentile),
    percentile: pct100(p.percentile),
    bucket: p.bucket,
    mode: p.mode,
    context: p.backtest ? ("backtest" as const) : ("pre_mail" as const),
    late: p.late,
    model_version: p.modelVersion,
    model_name: promoModelName(p.modelVersion),
    llms: (p.llms ?? []).map((u) => ({ model: u.model, name: u.name, parts: u.parts, roles: u.roles })),
    confidence: p.mode === "copy_only" ? ("low" as const) : ("normal" as const),
    likely_range: p.mode === "copy_only" && p.range ? { low_pct: pct100(p.range.low), high_pct: pct100(p.range.high), test_promos: p.range.n } : null,
    scored_at: p.scoredAt,
    version: p.versionLabel,
    parts: p.parts.map((part) => ({ part: part.key, label: part.label, percentile: pct100(part.percentile), detail: part.detail })),
    result: p.result ? { pull_rank_pct: pct100(p.result.pullRank), grade: rankGrade(p.result.pullRank), measured_at: p.result.measuredAt, landed_in_band: p.result.landedInBand, rerun: p.result.rerun ?? false } : null,
  };
}

const directionOf = (f: CopyFactor) => (f.direction === 1 ? "helps" : f.direction === -1 ? "hurts" : "neutral");

/** Factors that move the prediction first (a held rule with a direction), then gaps against the product's top third. */
export function topFactors(factors: readonly CopyFactor[], n: number) {
  const weight = (f: CopyFactor) => (f.direction !== 0 ? 2 : 0) + (f.gap ? 1 : 0);
  return [...factors]
    .sort((a, b) => weight(b) - weight(a))
    .slice(0, n)
    .map((f) => ({ key: f.key, label: f.label, group: f.group, value: f.value, status: f.status, direction: directionOf(f), gap: f.gap }));
}

/** Only the copy factors that moved the prediction: a held (or back-end) rule with a direction, top n. */
export function movingFactors(factors: readonly CopyFactor[], n: number) {
  return topFactors(
    factors.filter((f) => f.direction !== 0 && (f.status === "held" || f.status === "back_end_rule")),
    n,
  );
}

/**
 * Publisher, publication and gurus as agents see them: names from the Publications registry (the one canonical
 * record). Fields not linked yet fall back to the promo's legacy text, marked `linked: false`.
 */
export function registryJson(r: PromoRegistryView | null | undefined, fallback: { publisher: string | null; product: string | null; gurus: string[] }) {
  return {
    publisher: r?.publisher ? { name: r.publisher.name, linked: true } : fallback.publisher ? { name: fallback.publisher, linked: false } : null,
    publication: r?.publication ? { name: r.publication.name, code: r.publication.code, funnel: r.publication.funnel, ...(r.publication.typeLabel ? { type: r.publication.typeLabel } : {}), linked: true } : fallback.product ? { name: fallback.product, linked: false } : null,
    gurus: r?.gurus.length ? r.gurus.map((g) => ({ name: g.name, role: g.role, linked: true })) : fallback.gurus.map((name) => ({ name, linked: false })),
  };
}
