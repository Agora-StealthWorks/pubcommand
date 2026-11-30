/**
 * Copy lab (plan §6.4, testbed Part 3B): rank 2–5 variants of the same product's copy against each other and the
 * product's past promos. Pure helpers: the judge group, merging the two shuffled judge runs, "too close to call",
 * each variant's band and the held-rule answers that most separate it from the others. No database, no AI.
 *
 * FIREWALL: the judge group is built field by field from cleaned copy, the launch month and the offer type (through
 * h2h-group.ts). Variant labels, the comparison title, promo codes and the corpus's results never reach a request:
 * group labels are local ids and `buildBlindRequest` numbers the promos 1..N.
 */
import { scorePromo, type Answer, type Band, type OpeningReading, type PromoModelArtifact } from "../../../../../modules/promo-studio/model";
import { factorLabel, factorRule } from "./factor-labels";
import { buildH2hGroup, type CorpusPromo, type OwnPromo } from "./h2h-group";
import { leadCloseExcerpt } from "./readers/excerpts";
import type { H2hItem, OfferType } from "./readers/firewall";
import { R2_TIMELINESS_KEYS } from "./readers/rubrics";

export { copyLabNewHref, COPY_LAB_PATH, MAX_VARIANTS, MIN_VARIANTS, VARIANT_KEYS, type VariantKey } from "./copy-lab-href";

/** Past promos of the product shown to the judge next to the variants. */
export const MAX_PAST_PROMOS = 10;

export const HONEST_LINE = "Within one product this ranking correlates about +0.3 with results. Use it to choose what to split-test first.";

/** The group label of a variant (never sent to the model). */
export const variantLabel = (key: string) => `variant:${key}`;
const isVariant = (label: string) => label.startsWith("variant:");
const keyOf = (label: string) => label.slice("variant:".length);

const validMonth = (m: string | null | undefined): string | undefined => (m && /^\d{4}-(0[1-9]|1[0-2])$/.test(m) ? m : undefined);

/**
 * The judge group: every variant (label `variant:<key>`) and up to 10 of the product's earlier promos from the
 * training corpus and this organization's own scored promos (most recent first, launched before the planned
 * month when one is given). Past promos are left out when the product has fewer than two.
 */
export function buildLabGroup(input: {
  variants: readonly { key: string; cleanCopy: string }[];
  product: string;
  bucket: "fe" | "be";
  launchMonth: string | null;
  corpus: readonly CorpusPromo[];
  own: readonly OwnPromo[];
  /** The source promo's own creative code: never one of the past promos. */
  excludeCodeKey?: string | null;
  max?: number;
}): { items: H2hItem[]; pastPromos: number } {
  const offerType: OfferType = input.bucket === "be" ? "back-end" : "front-end";
  const month = validMonth(input.launchMonth);
  const variants: H2hItem[] = input.variants.map((v) => ({
    label: variantLabel(v.key),
    ...(month ? { launchMonth: month } : {}),
    offerType,
    excerpt: leadCloseExcerpt(v.cleanCopy),
  }));
  const first = input.variants[0];
  const past =
    first && input.product
      ? buildH2hGroup({
          self: { cleanCopy: first.cleanCopy, launchMonth: month ?? null, bucket: input.bucket, codeKey: input.excludeCodeKey ?? null, product: input.product },
          corpus: input.corpus,
          own: input.own,
          max: input.max ?? MAX_PAST_PROMOS,
        })
      : null;
  const others = past ? past.items.slice(1) : [];
  return { items: [...variants, ...others], pastPromos: others.length };
}

// ---------------------------------------------------------------------------------------------------------
// The two judge runs

export type JudgeRun = { ranking: readonly string[] };

/** One run's variant order (best first): the group ranking with past promos left out. */
export function variantOrder(ranking: readonly string[]): string[] {
  return ranking.filter(isVariant).map(keyOf);
}

export type MergedRanking = {
  /** Variant keys, best first. */
  order: string[];
  /** True when the runs name a different top variant, or only one run answered. */
  tooClose: boolean;
  /** Each variant's position in the whole group (0 = best), averaged over the runs. */
  positions: Record<string, number>;
  groupSize: number;
};

/**
 * Merge the judge runs: variants sorted by their average position in the group (ties keep run 1's order).
 * "Too close to call" when the two runs' top variants differ, or when only one run answered.
 */
export function mergeRankings(runs: readonly JudgeRun[]): MergedRanking {
  if (!runs.length) throw new Error("No judge run answered.");
  const groupSize = runs[0]!.ranking.length;
  const keys = variantOrder(runs[0]!.ranking);
  const positions: Record<string, number> = {};
  for (const key of keys) {
    const at = runs.map((r) => r.ranking.indexOf(variantLabel(key))).filter((i) => i >= 0);
    positions[key] = at.reduce((s, i) => s + i, 0) / Math.max(1, at.length);
  }
  const order = [...keys].sort((a, b) => positions[a]! - positions[b]! || keys.indexOf(a) - keys.indexOf(b));
  const tops = runs.map((r) => variantOrder(r.ranking)[0]);
  const tooClose = runs.length < 2 || tops.some((t) => t !== tops[0]);
  return { order, tooClose, positions, groupSize };
}

// ---------------------------------------------------------------------------------------------------------
// Bands

const bandOfShare = (share: number): Band => (share < 1 / 3 ? "low" : share < 2 / 3 ? "middle" : "high");

/** The band from the head-to-head position alone (0 = best of the group). */
export function h2hBand(position: number, groupSize: number): { band: Band; share: number } {
  const share = groupSize > 1 ? 1 - position / (groupSize - 1) : 0.5;
  return { band: bandOfShare(share), share };
}

/**
 * The band from the model's copy-only parts the Copy lab reads: the second reading (4b), the lead reading through
 * the opening model (4c) and the counted traits (4d). Each part becomes a percentile of the bucket's training
 * promos; their mean, cut in thirds, is the band. The full reading (4a) is not run here, so it is not used.
 */
export function copyBand(
  input: { bucket: "fe" | "be"; product: string; secondReading: Record<string, Answer>; leadReading: OpeningReading; traits: Record<string, number>; hasMailMonth: boolean },
  art: PromoModelArtifact,
): { band: Band; percentile: number; parts: { second: number; lead: number; traits: number } } {
  const result = scorePromo(
    { bucket: input.bucket, product: input.product, fullReading: {}, secondReading: input.secondReading, openingReading: input.leadReading, traits: input.traits, hasMailMonth: input.hasMailMonth },
    art,
  );
  const parts = { second: result.percentiles.b, lead: result.percentiles.c, traits: result.percentiles.d };
  const mean = (parts.second + parts.lead + parts.traits) / 3;
  return { band: bandOfShare(mean), percentile: mean, parts };
}


// ---------------------------------------------------------------------------------------------------------
// The answers that most separate a variant from the others

export type VariantAnswers = { key: string; lead: Record<string, Answer>; r2: Record<string, Answer> };

export type Separator = {
  /** `lead.hook`, `r2.x_new_to_own`… */
  factor: string;
  label: string;
  /** This variant's answer (averaged over the two runs). */
  value: number;
  /** The other variants' mean. */
  othersMean: number;
  /** Difference in the helpful direction: positive means this variant does better on a held rule. */
  edge: number;
};

const num = (v: Answer): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};

/** The label of a factor; lead answers reuse the opening labels with "lead" in place of "opening". */
export function separatorLabel(factor: string): string {
  if (factor.startsWith("lead.")) return factorLabel(`opening.${factor.slice(5)}`).label.replace(/opening/i, "lead");
  return factorLabel(factor).label;
}

/** The held-rule answers the Copy lab compares: rules that held (or reversed) with a known direction, in this bucket. */
export function heldFactors(answers: readonly VariantAnswers[], bucket: "front_end" | "back_end", hasMailMonth: boolean): { factor: string; direction: 1 | -1 }[] {
  const keys = new Set<string>();
  for (const a of answers) {
    for (const k of Object.keys(a.lead)) keys.add(`lead.${k}`);
    for (const k of Object.keys(a.r2)) keys.add(`r2.${k}`);
  }
  const out: { factor: string; direction: 1 | -1 }[] = [];
  for (const factor of [...keys].sort()) {
    const bare = factor.slice(factor.indexOf(".") + 1);
    if (!hasMailMonth && (R2_TIMELINESS_KEYS as readonly string[]).includes(bare)) continue;
    const rule = factorRule(factor, bucket);
    if (rule.direction === 0) continue;
    if (rule.status !== "held" && rule.status !== "back_end_rule" && rule.status !== "reversed") continue;
    out.push({ factor, direction: rule.direction });
  }
  return out;
}

const valueOf = (a: VariantAnswers, factor: string): number | null => {
  const [part, ...rest] = factor.split(".");
  return num((part === "lead" ? a.lead : a.r2)[rest.join(".")]);
};

/**
 * For each variant, the (up to) three held-rule answers where it differs most from the other variants' mean,
 * largest difference first. Differences under 0.25 of a point are ignored.
 */
export function separatingAnswers(answers: readonly VariantAnswers[], bucket: "front_end" | "back_end", hasMailMonth: boolean, limit = 3): Record<string, Separator[]> {
  const factors = heldFactors(answers, bucket, hasMailMonth);
  const out: Record<string, Separator[]> = {};
  for (const a of answers) {
    const list: Separator[] = [];
    for (const { factor, direction } of factors) {
      const value = valueOf(a, factor);
      const others = answers.filter((o) => o.key !== a.key).map((o) => valueOf(o, factor)).filter((v): v is number => v !== null);
      if (value === null || !others.length) continue;
      const othersMean = others.reduce((s, v) => s + v, 0) / others.length;
      const edge = (value - othersMean) * direction;
      if (Math.abs(edge) < 0.25) continue;
      list.push({ factor, label: separatorLabel(factor), value: round(value), othersMean: round(othersMean), edge: round(edge) });
    }
    out[a.key] = list.sort((x, y) => Math.abs(y.edge) - Math.abs(x.edge) || x.factor.localeCompare(y.factor)).slice(0, limit);
  }
  return out;
}

const round = (v: number) => Math.round(v * 100) / 100;
