/**
 * Pure helpers for the promo record page: band and percentile wording, factor grouping and
 * filtering, the lifecycle order of versions. No React here, so they are unit-tested.
 */
import type { CopyFactor, PromoBand, PromoBucket, PromoModelView, PromoVersionView, RuleStatus } from "../view-types";

export const BAND_LABEL: Record<PromoBand, string> = { low: "Low", middle: "Middle", high: "High" };
export const BUCKET_LABEL: Record<PromoBucket, string> = { front_end: "front-end", back_end: "back-end" };

/** Text and background classes for a band (green high, amber middle, red low). */
export const BAND_TONE: Record<PromoBand, { text: string; box: string }> = {
  high: { text: "text-[#067647]", box: "bg-[#ecfdf3]" },
  middle: { text: "text-[#b54708]", box: "bg-[#fffaeb]" },
  low: { text: "text-[#b42318]", box: "bg-[#fef3f2]" },
};

/** 0..1 (or 0..100) → whole percentile 0..100. */
export function toPercentile(value: number): number {
  const scaled = value > 1 ? value : value * 100;
  return Math.max(0, Math.min(100, Math.round(scaled)));
}

export { letterGrade, rankGrade } from "../grades";
import { rankGrade as rankGradeOf } from "../grades";

/** 81 → "81st", 12 → "12th", 22 → "22nd". */
export function ordinal(n: number): string {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  return `${n}${({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th"}`;
}

/** "81st percentile · front-end". */
export function percentileLine(percentile: number, bucket: PromoBucket): string {
  return `${ordinal(toPercentile(percentile))} percentile · ${BUCKET_LABEL[bucket]}`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** ISO date → "30 Nov 2026" (UTC, so server and browser agree). */
export function shortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** "2027-02" or an ISO date → "Feb 2027". */
export function monthLabel(value: string | null): string | null {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})/.exec(value);
  if (!match) return value;
  return `${MONTHS[Number(match[2]) - 1] ?? match[2]} ${match[1]}`;
}

/** Pull rank (0..1 within its bucket) shown as "0.93" (the raw value, for tooltips). */
export function pullRankLabel(rank: number): string {
  return rank.toFixed(2);
}

/** An actual result the way a prediction reads: "B · 55th percentile" (grade, then the pull rank as a percentile). */
export function resultLine(rank: number): string {
  const grade = rankGradeOf(rank);
  return `${grade ? `${grade} · ` : ""}${ordinal(toPercentile(rank))} percentile`;
}

/** What the letter grades mean, shown wherever a grade shows. */
export const GRADE_LEGEND = "A = top third, B = middle third, C/D = bottom third. Percentiles are within front-end or within back-end promos.";

/** The note on a re-run's actual result. */
export const RERUN_NOTE = "Re-run: first sold more than 60 days after its mail month. Re-runs pull worse for reasons the copy can't fix.";

/** A copy-only prediction's likely range: "likely 62nd–97th percentile". */
export function rangeLine(range: { low: number; high: number }): string {
  return `likely ${ordinal(toPercentile(range.low))}–${ordinal(toPercentile(range.high))} percentile`;
}

export const GROUP_ORDER: CopyFactor["group"][] = ["opening", "lead", "idea", "construction", "timing", "proof_offer_close", "traits", "other"];

export const GROUP_LABEL: Record<CopyFactor["group"], string> = {
  opening: "Opening (first ~170 words)",
  lead: "Lead (800–1,000 words)",
  idea: "Idea and belief",
  construction: "Construction",
  timing: "Timing (as of mail month)",
  proof_offer_close: "Proof, offer and close",
  traits: "Counted traits (word counts)",
  other: "Other",
};

/** Short labels for the at-a-glance strip. */
export const GROUP_SHORT: Record<CopyFactor["group"], string> = {
  opening: "Opening",
  lead: "Lead",
  idea: "Idea and belief",
  construction: "Construction",
  timing: "Timing",
  proof_offer_close: "Proof, offer, close",
  traits: "Counted traits",
  other: "Other",
};

export const STATUS_LABEL: Record<RuleStatus, string> = {
  held: "held",
  not_held: "not held",
  reversed: "reversed",
  unproven: "in the score",
  retired: "retired",
  no_effect_in_product: "no effect in product",
  back_end_rule: "back-end rule",
};

export type StatusTone = "ok" | "danger" | "neutral" | "accent";
export const STATUS_TONE: Record<RuleStatus, StatusTone> = {
  held: "ok",
  not_held: "neutral",
  reversed: "danger",
  unproven: "neutral",
  retired: "neutral",
  no_effect_in_product: "neutral",
  back_end_rule: "accent",
};

/** "all": the held factors, with every other input under "Show all inputs"; "gaps": held factors below the top third. */
export type FactorFilter = "all" | "gaps";

/** ?filter=: "gaps", else the default view (the old "held" filter is the default view now). */
export function parseFactorFilter(value: string | undefined | null): FactorFilter {
  return value === "gaps" ? "gaps" : "all";
}

/**
 * Factors that held when tested on their own (rules.ts status held; back-end rules count on back-end promos, where
 * factorRule marks them "back_end_rule"). The record shows these first; everything else is "all inputs".
 */
export function isHeldFactor(factor: CopyFactor): boolean {
  return factor.status === "held" || factor.status === "back_end_rule";
}

/** The copy factors tab's split: held factors shown, every other input collapsed under "Show all inputs (N)". */
export function splitFactors(factors: CopyFactor[]): { held: CopyFactor[]; rest: CopyFactor[] } {
  return { held: factors.filter(isHeldFactor), rest: factors.filter((f) => !isHeldFactor(f)) };
}

/** Rules that carry weight in the explanation: held, reversed and back-end rules. */
export function isRule(status: RuleStatus): boolean {
  return status === "held" || status === "reversed" || status === "back_end_rule";
}

export function filterFactors(factors: CopyFactor[], filter: FactorFilter): CopyFactor[] {
  if (filter === "gaps") return factors.filter((f) => f.gap);
  return factors;
}

/** Factors grouped in display order; empty groups are left out. Order inside a group is kept. */
export function groupFactors(factors: CopyFactor[]): { group: CopyFactor["group"]; label: string; factors: CopyFactor[] }[] {
  return GROUP_ORDER.map((group) => ({ group, label: GROUP_LABEL[group], factors: factors.filter((f) => f.group === group) })).filter((g) => g.factors.length > 0);
}

/** One heat cell: strength 0..3, or "hurts" when a rule that hurts is present. */
export type HeatCell = { key: string; label: string; level: 0 | 1 | 2 | 3; hurts: boolean };

/** Strength of a factor on a 0..3 scale (yes = 3, no = 0); counts and categories have none. */
export function factorStrength(factor: CopyFactor): 0 | 1 | 2 | 3 | null {
  const v = factor.value;
  if (v.kind === "scale") {
    if (v.max <= 0) return 0;
    return Math.max(0, Math.min(3, Math.round((v.level / v.max) * 3))) as 0 | 1 | 2 | 3;
  }
  if (v.kind === "yes_no") return v.yes ? 3 : 0;
  return null;
}

/** The at-a-glance strip: one row per group with scale or yes/no factors. Opening and lead share a row. */
export function heatStrip(factors: CopyFactor[], maxCells = 8): { label: string; cells: HeatCell[] }[] {
  const rows: { label: string; groups: CopyFactor["group"][] }[] = [
    { label: "Opening and lead", groups: ["opening", "lead"] },
    { label: "Idea and belief", groups: ["idea"] },
    { label: "Construction", groups: ["construction"] },
    { label: "Timing", groups: ["timing"] },
    { label: "Proof, offer, close", groups: ["proof_offer_close"] },
  ];
  return rows
    .map((row) => ({
      label: row.label,
      cells: factors
        .filter((f) => row.groups.includes(f.group))
        .flatMap((f): HeatCell[] => {
          const level = factorStrength(f);
          if (level == null) return [];
          return [{ key: f.key, label: f.label, level, hurts: level > 0 && f.direction < 0 && isRule(f.status) }];
        })
        .slice(0, maxCells),
    }))
    .filter((row) => row.cells.length > 0);
}

/** The rules that moved this promo most: present (strength > 0) rules with a direction. Helps first, keeping room for up to two that hurt. */
export function movedBy(factors: CopyFactor[], limit = 5): CopyFactor[] {
  const present = factors
    .filter((f) => isRule(f.status) && f.direction !== 0 && (factorStrength(f) ?? 1) > 0)
    .sort((a, b) => (factorStrength(b) ?? 0) - (factorStrength(a) ?? 0));
  const hurts = present.filter((f) => f.direction < 0).slice(0, Math.min(2, limit));
  const helps = present.filter((f) => f.direction > 0).slice(0, limit - hurts.length);
  return [...helps, ...hurts];
}

/** Versions oldest first (the lifecycle runs left to right). Ties keep the loader's order. */
export function lifecycle(versions: PromoVersionView[]): PromoVersionView[] {
  return versions
    .map((v, i) => ({ v, i }))
    .sort((a, b) => Date.parse(a.v.createdAt) - Date.parse(b.v.createdAt) || a.i - b.i)
    .map(({ v }) => v);
}

/** One line under a version's label in the lifecycle strip. */
export function versionNote(version: PromoVersionView, scoringThis: boolean): string {
  const parts = [monthLabel(version.mailMonth) ?? shortDate(version.createdAt).replace(/^\d+ /, "")];
  if (version.isPrimary) parts.push("primary");
  if (scoringThis) parts.push("scoring");
  else if (version.status === "draft") parts.push("draft");
  else if (version.status === "retired") parts.push("retired");
  if (version.predictionBand) parts.push(`${BAND_LABEL[version.predictionBand]} band`);
  return parts.join(" · ");
}

/** "Score now" shows when the model can run, nothing is running, and the newest version has no prediction. */
export function needsScore(view: PromoModelView): boolean {
  if (!view.canScore || view.scoring.state === "running") return false;
  if (!view.prediction) return true;
  const newest = lifecycle(view.versions).at(-1);
  return Boolean(newest && newest.predictionBand == null);
}

/** The version shown: the one asked for, else the primary, else the newest. */
export function viewedVersion(versions: PromoVersionView[], versionId?: string | null): PromoVersionView | null {
  return versions.find((v) => v.id === versionId) ?? versions.find((v) => v.isPrimary) ?? lifecycle(versions).at(-1) ?? null;
}

/** Value text for count and category factors. */
export function factorValueText(factor: CopyFactor): string | null {
  const v = factor.value;
  if (v.kind === "count") return v.unit ? `${v.value} ${v.unit}` : String(v.value);
  if (v.kind === "category") return v.label;
  if (v.kind === "yes_no") return v.yes ? "Yes" : "No";
  return null;
}

/** What the page shows when the pipeline has nothing for this promo yet. */
export function emptyView(promoId: string): PromoModelView {
  return {
    promoId,
    headline: { eyebrow: null, headline: null, subhead: null },
    bucket: null,
    product: null,
    creativeCode: null,
    codes: [],
    breakdown: null,
    prediction: null,
    factors: [],
    versions: [],
    scoring: { state: "none" },
    canScore: false,
  };
}

/** The record's six tabs. Documents, Package, Copy, Details, Training and History are sections of More. */
export const RECORD_TABS = [
  { id: "breakdown", label: "Breakdown" },
  { id: "factors", label: "Copy factors" },
  { id: "review", label: "Review" },
  { id: "versions", label: "Versions & drafts" },
  { id: "results", label: "Results" },
  { id: "more", label: "More" },
] as const;
export type RecordTab = (typeof RECORD_TABS)[number]["id"];

/** The sections of More, in order; each id is also its anchor (#files…) and its old ?tab= id. */
export const MORE_SECTIONS = [
  { id: "files", label: "Documents" },
  { id: "package", label: "Package" },
  { id: "copy", label: "Copy" },
  { id: "details", label: "Details" },
  { id: "training", label: "Training (read-only)" },
  { id: "history", label: "History" },
] as const;
export type MoreSection = (typeof MORE_SECTIONS)[number]["id"];

/** Old analyzer tab keys (?tab=summary…) now live under Review; they map to its sections. */
const REVIEW_SECTION_KEYS = ["live", "summary", "overview", "headline", "outline", "sixteen", "offer", "tease", "compliance", "cub"];

/**
 * Reads ?tab=: unknown → Breakdown; old review keys → Review with that section; old Documents, Package, Copy, Details,
 * Training and History tabs → More with that section as `anchor`.
 */
export function resolveRecordTab(tab: string | undefined, section?: string): { tab: RecordTab; section: string | null; anchor: MoreSection | null } {
  if (tab && REVIEW_SECTION_KEYS.includes(tab)) return { tab: "review", section: tab, anchor: null };
  const more = MORE_SECTIONS.find((s) => s.id === tab);
  if (more) return { tab: "more", section: null, anchor: more.id };
  const found = RECORD_TABS.find((t) => t.id === tab);
  return { tab: found ? found.id : "breakdown", section: found?.id === "review" ? (section ?? null) : null, anchor: null };
}

/**
 * Where an old ?tab= link (files, package, copy, details, training, history) now lives: the same page with
 * tab=more and the section's anchor, keeping every other parameter. Null when the link is already current.
 */
export function legacyTabHref(basePath: string, query: Readonly<Record<string, string | undefined>>): string | null {
  const { anchor } = resolveRecordTab(query.tab);
  if (!anchor) return null;
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) if (value !== undefined && key !== "tab") search.set(key, value);
  search.set("tab", "more");
  return `${basePath}?${search.toString()}#${anchor}`;
}
