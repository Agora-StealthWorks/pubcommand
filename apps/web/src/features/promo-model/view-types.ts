import type { BucketSource } from "./registry-core";
import type { PromoRegistryView } from "./registry-links";
import type { DirectoryMailDate } from "./directory-core";
/**
 * The contract between the Promo Model pipeline (server, loads data) and the promo record page (UI).
 * Plain serializable data only, so a server component can pass it to client components.
 */

export type PromoBand = "low" | "middle" | "high";
export type PromoBucket = "front_end" | "back_end";

/** "What this promo is": written by the review pass from the Offer, Tease and Facts sections; staff can correct it. */
export type PromoBreakdown = {
  about: string | null;
  bigIdea: string | null;
  mechanism: string | null;
  expert: string | null;
  product: string | null;
  price: string | null;
  payment: string | null;
  premiums: string[];
  guarantee: string | null;
  urgency: string | null;
  teased: { what: string; guess: string | null; confidence: "high" | "medium" | "low" | null } | null;
  /** True once a staff member edited it (the review pass no longer overwrites it). */
  editedByStaff: boolean;
};

export type PredictionPart = { key: "copy" | "product_average" | "head_to_head"; label: string; percentile: number | null; detail: string };

export type PromoPredictionView = {
  id: string;
  scoredAt: string;
  modelVersion: string;
  band: PromoBand;
  /** 0..1 within its bucket. */
  percentile: number;
  bucket: PromoBucket;
  mode: "full" | "copy_only";
  parts: PredictionPart[];
  /** Scored after the code's first sale: kept out of tracking. */
  late: boolean;
  /** Backtest scores of older promos (not scored before mailing). */
  backtest: boolean;
  versionLabel: string | null;
  /** `rerun`: first sale more than 60 days after the mail month (pull.ts isRerun): pulls worse for reasons the copy cannot fix. */
  result: { pullRank: number; measuredAt: string; landedInBand: boolean; rerun?: boolean } | null;
  /**
   * Copy-only predictions: where the training promos the copy part scored most like this one actually landed
   * (middle two-thirds of their pull ranks, 0..1; copy-range.ts). Null for full predictions.
   */
  range?: { low: number; high: number; n: number } | null;
  /** The LLMs behind this analysis, one entry per model (provenance.ts). */
  llms?: { model: string; name: string; parts: string[]; roles: string }[];
};

export type RuleStatus = "held" | "not_held" | "reversed" | "unproven" | "retired" | "no_effect_in_product" | "back_end_rule";

/** One detected copy factor: a reader answer or a counted trait. */
export type CopyFactor = {
  key: string;
  label: string;
  group: "opening" | "lead" | "idea" | "construction" | "timing" | "proof_offer_close" | "traits" | "other";
  /** 0..3 scale answers, yes/no, a category or a count. */
  value: { kind: "scale"; level: number; max: number } | { kind: "yes_no"; yes: boolean } | { kind: "category"; label: string } | { kind: "count"; value: number; unit?: string };
  status: RuleStatus;
  /** +1 helps, -1 hurts, 0 neutral, when status is held/reversed/back_end_rule. */
  direction: -1 | 0 | 1;
  /** Below the product's top-third promos on a held factor: the "gaps" filter. */
  gap: boolean;
  /** The ⓘ text: what the factor is and how it is weighted (factor-help.ts). */
  help: string;
  /** Counted traits only: a generic theme (Readability, Emotion, Persuasion…). */
  theme?: string;
};

export type PromoVersionView = {
  id: string;
  label: string;
  status: "draft" | "live" | "retired";
  source: string;
  wordCount: number | null;
  pageCount: number | null;
  isPrimary: boolean;
  mailMonth: string | null;
  createdAt: string;
  predictionBand: PromoBand | null;
};

export type ScoringState =
  | { state: "none" }
  | { state: "running"; step: string; startedAt: string }
  | { state: "failed"; reason: string }
  | { state: "done" };

export type PromoModelView = {
  /** Who decided the bucket: staff | publication | promo_type | jev (registry-core BUCKET_SOURCE_LABEL). */
  typeSource?: BucketSource | null;
  /**
   * Its publication's type is its own group (Pro) or not graded: no bucket and no grade. `label`: the type's name;
   * `reason`: "Not graded yet: the Promo Model grades only Front-end and Back-end promos."
   */
  ungraded?: { label: string; reason: string } | null;
  /** Publisher, publication and gurus from the Publications registry (names from the registry). */
  registry?: PromoRegistryView | null;
  promoId: string;
  headline: { eyebrow: string | null; headline: string | null; subhead: string | null };
  bucket: PromoBucket | null;
  product: string | null;
  creativeCode: string | null;
  /** The planned mail month a person set (YYYY-MM), the form default. Optional for older callers. */
  mailMonth?: string | null;
  /** The Mail date: Reporting's earliest mail date across the promo's codes (with later re-mailings), else the planned or approximate month (reporting-results.ts). */
  mailDate?: DirectoryMailDate | null;
  codes: { kind: string; code: string }[];
  breakdown: PromoBreakdown | null;
  prediction: PromoPredictionView | null;
  /** For the version being viewed (default the primary). */
  factors: CopyFactor[];
  versions: PromoVersionView[];
  scoring: ScoringState;
  /** True when the model can score (AI configured). */
  canScore: boolean;
  /**
   * The product whose top-third promos the "gaps" compare against, or null when there is no fair baseline (no
   * top-third row for the product, or fewer earlier measured promos than the model needs). Null hides the gaps.
   */
  gapBaseline?: { product: string; n: number } | null;
};
