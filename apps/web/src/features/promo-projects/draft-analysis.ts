import { averageRuns, bookTraits, percentile, scorePromo, type Answer, type Band, type PromoModelArtifact } from "../../../../../modules/promo-studio/model";
import { loadModelArtifact } from "../promo-model/artifacts";
import { buildFactors } from "../promo-model/factor-labels";
import { cleanForModel, MIN_TEXT_CHARS, openingFrom, READER_MODEL, wordCount } from "../promo-model/pipeline";
import type { BlindInput } from "../promo-model/readers/firewall";
import { runReading, type ReadingResult, type SavedReading } from "../promo-model/readers/run";
import type { Answers } from "../promo-model/readers/rubrics";
import type { CopyFactor } from "../promo-model/view-types";

/**
 * Analysis of one draft of a promo project, with the Promo Analyzer's own model (no new analyzer): the Promo Model's
 * blind readers read the cleaned draft twice each (full reading, second reading, opening), the counted traits are
 * taken from the text, and `scorePromo` scores the copy alone (no product history, no head-to-head, no web search).
 * The copy score is shown out of 100 (its percentile among the training promos of the same type), with group scores
 * out of 10 and the strongest and weakest proven factors.
 *
 * FIREWALL for drafts: nothing is saved to the Promo Model (no promo_readings, no prediction, no promo_versions row);
 * the result is stored only on the draft (promo_drafts.analysis). The Brain never sees it.
 */

export type DraftGroupKey = "idea" | "lead" | "proof" | "close" | "construction";

/** The proof questions of the Promo Analyzer's "proof, offer and close" group; the rest of that group is the close. */
const PROOF_KEYS = new Set(["r1.proof_amount", "r1.proof_variety", "r1.proof_adjacent", "r1.track_record", "r1.testimonials", "r2.x_win_count_guarantee"]);

export const DRAFT_GROUPS: { key: DraftGroupKey; label: string; from: CopyFactor["group"][]; only?: (key: string) => boolean }[] = [
  { key: "idea", label: "Big idea", from: ["idea"] },
  { key: "lead", label: "Lead", from: ["opening", "lead"] },
  { key: "proof", label: "Proof", from: ["proof_offer_close"], only: (k) => PROOF_KEYS.has(k) },
  { key: "close", label: "Close", from: ["proof_offer_close"], only: (k) => !PROOF_KEYS.has(k) },
  { key: "construction", label: "Flow", from: ["construction"] },
];

/** The group scores shown next to a draft on the project page (the draft page shows them all). */
export const ROW_GROUPS: readonly DraftGroupKey[] = ["idea", "lead", "proof", "close"];

export type DraftAnalysis = {
  version: 1;
  modelVersion: string;
  bucket: "front_end" | "back_end";
  /** Set when the type was assumed (no publication type yet). */
  bucketNote: string | null;
  words: number;
  /** Copy score out of 100. */
  score: number;
  band: Band;
  /** The four copy parts, each out of 100. */
  parts: { full: number; second: number; opening: number; traits: number };
  /** Group scores out of 10 (proven and other scale answers of the readers). */
  groups: { key: DraftGroupKey; label: string; score: number | null }[];
  /** Up to three proven factors the draft does well, and up to three to work on. */
  strengths: string[];
  workOn: string[];
  /** Factor key → level 0..1 (the readers' averaged answers), for "what changed since the previous draft". */
  levels: Record<string, number>;
  labels: Record<string, string>;
};

export type DraftChange = { score: number; groups: { label: string; delta: number }[]; better: string[]; worse: string[] };

const pct = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 100);

/** Questions where more is worse (hype, boring or confusing passages): a group score counts them as 1 − level. */
export const NEGATIVE_KEYS: ReadonlySet<string> = new Set(["r1.confusing", "r1.unbelievable", "r1.boring", "r1.hype"]);

/** A factor's level as "how good" 0..1 (negative questions turned around). */
function goodness(key: string, l: number): number {
  return NEGATIVE_KEYS.has(key) ? 1 - l : l;
}

/** Group scores out of 10: the average "how good" of each group's scale and yes/no answers (pure). */
export function groupScores(factors: readonly CopyFactor[]): DraftAnalysis["groups"] {
  return DRAFT_GROUPS.map((g) => {
    const values = factors
      .filter((f) => g.from.includes(f.group) && (!g.only || g.only(f.key)))
      .flatMap((f) => {
        const l = level(f);
        return l === null ? [] : [goodness(f.key, l)];
      });
    return { key: g.key, label: g.label, score: values.length ? Math.round((values.reduce((s, v) => s + v, 0) / values.length) * 10) : null };
  });
}

function level(f: CopyFactor): number | null {
  if (f.value.kind === "scale") return f.value.max > 0 ? Math.max(0, Math.min(1, f.value.level / f.value.max)) : null;
  if (f.value.kind === "yes_no") return f.value.yes ? 1 : 0;
  return null;
}

/** Proven factors (held, or a rule for this type) the draft does well and less well, by how far it sits from the middle. */
function strengthsOf(factors: readonly CopyFactor[]): { strengths: string[]; workOn: string[] } {
  const proven = factors
    .filter((f) => f.group !== "traits" && f.direction !== 0 && (f.status === "held" || f.status === "back_end_rule"))
    .map((f) => ({ f, l: level(f) }))
    .filter((x): x is { f: CopyFactor; l: number } => x.l !== null)
    .map(({ f, l }) => ({ label: f.label, edge: (l - 0.5) * f.direction }));
  const strengths = proven.filter((x) => x.edge >= 0.2).sort((a, b) => b.edge - a.edge || a.label.localeCompare(b.label)).slice(0, 3).map((x) => x.label);
  const workOn = proven.filter((x) => x.edge <= -0.2).sort((a, b) => a.edge - b.edge || a.label.localeCompare(b.label)).slice(0, 3).map((x) => x.label);
  return { strengths, workOn };
}

/** The stored analysis from the readers' averaged answers and the model's result (pure). */
export function summarizeDraft(input: {
  art: PromoModelArtifact;
  bucket: "front_end" | "back_end";
  bucketNote: string | null;
  words: number;
  answers: { r1: Record<string, Answer>; r2: Record<string, Answer>; opening: Record<string, Answer> };
  traits: Record<string, number>;
  hasMailMonth: boolean;
}): DraftAnalysis {
  const mb = input.bucket === "back_end" ? "be" : "fe";
  const result = scorePromo(
    { bucket: mb, product: "", fullReading: input.answers.r1, secondReading: input.answers.r2, openingReading: openingFrom(input.answers.opening), traits: input.traits, h2h: null, hasMailMonth: input.hasMailMonth },
    input.art,
  );
  const dist = input.art.distributions[mb];
  const cuts = input.art.bands[mb].copy;
  const band: Band = result.copy < cuts[0] ? "low" : result.copy < cuts[1] ? "middle" : "high";
  const factors = buildFactors({ answers: { r1: input.answers.r1 as Record<string, number | string>, r2: input.answers.r2 as Record<string, number | string>, opening: input.answers.opening as Record<string, number | string> }, traits: null, bucket: input.bucket });
  const levels: Record<string, number> = {};
  const labels: Record<string, string> = {};
  for (const f of factors) {
    const l = level(f);
    if (l === null) continue;
    levels[f.key] = Math.round(l * 100) / 100;
    labels[f.key] = f.label;
  }
  const groups = groupScores(factors);
  return {
    version: 1,
    modelVersion: result.version,
    bucket: input.bucket,
    bucketNote: input.bucketNote,
    words: input.words,
    score: pct(percentile(dist.copy, result.copy)),
    band,
    parts: { full: pct(result.percentiles.a), second: pct(result.percentiles.b), opening: pct(result.percentiles.c), traits: pct(result.percentiles.d) },
    groups,
    ...strengthsOf(factors),
    levels,
    labels,
  };
}

/** What changed from the previous analyzed draft to this one (pure): score, group scores and factors that moved. */
export function compareDrafts(previous: DraftAnalysis | null, current: DraftAnalysis | null): DraftChange | null {
  if (!previous || !current) return null;
  const groups = current.groups.flatMap((g) => {
    const before = previous.groups.find((p) => p.key === g.key)?.score;
    return g.score !== null && before !== null && before !== undefined && g.score !== before ? [{ label: g.label, delta: g.score - before }] : [];
  });
  const moved = Object.keys(current.levels)
    .filter((k) => k in previous.levels)
    // "Better" means better copy: less hype is better.
    .map((k) => ({ label: current.labels[k] ?? k, delta: goodness(k, current.levels[k]!) - goodness(k, previous.levels[k]!) }))
    .filter((m) => Math.abs(m.delta) >= 0.25)
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta) || a.label.localeCompare(b.label));
  return {
    score: current.score - previous.score,
    groups,
    better: moved.filter((m) => m.delta > 0).slice(0, 3).map((m) => m.label),
    worse: moved.filter((m) => m.delta < 0).slice(0, 3).map((m) => m.label),
  };
}

/** A stored analysis, or null when the JSON is not one. */
export function readDraftAnalysis(value: unknown): DraftAnalysis | null {
  const v = value as Partial<DraftAnalysis> | null;
  return v && v.version === 1 && typeof v.score === "number" && Array.isArray(v.groups) ? (v as DraftAnalysis) : null;
}

export type Reader = (opts: Parameters<typeof runReading>[0]) => Promise<ReadingResult>;

export type AnalyzeInput = {
  text: string;
  title: string;
  bucket: "front_end" | "back_end" | null;
  /** "YYYY-MM": the planned launch month (the second reading's timeliness questions use it). */
  launchMonth: string | null;
  /** Reading usage (AI usage log); never a promo_readings row. */
  onUsage?: (reading: SavedReading) => Promise<void> | void;
  /** Tests: a fake reader. */
  reader?: Reader;
};

/** Read and score a draft's text. Saves nothing: the caller stores the result on the draft. */
export async function analyzeDraftText(input: AnalyzeInput): Promise<{ ok: true; analysis: DraftAnalysis } | { ok: false; error: string }> {
  const clean = cleanForModel(input.text, { title: input.title });
  if (clean.length < MIN_TEXT_CHARS) return { ok: false, error: "This draft has too little copy to analyze." };
  const bucket = input.bucket ?? "front_end";
  const bucketNote = input.bucket ? null : "The promo has no publication yet, so it was read as a front-end promo. Pick its publication to set its type.";
  const reader = input.reader ?? runReading;
  const offerType = bucket === "back_end" ? "back-end" : "front-end";
  const twice = async <P extends "r1" | "r2" | "opening">(part: P, blind: BlindInput[P]) => {
    // current: false — a draft's second reading never searches the web.
    const runs = await Promise.all([1, 2].map((run) => reader({ part, input: blind, model: READER_MODEL, run, current: false, save: input.onUsage, feature: "promo-drafts.reader" })));
    const ok = runs.filter((r): r is Extract<ReadingResult, { status: "ok" }> => r.status === "ok");
    if (!ok.length) throw new Error((runs[0] as { reason?: string }).reason ?? "A reading failed.");
    return averageRuns(ok.map((r) => r.answers as Answers));
  };
  try {
    const [r1, r2, opening] = await Promise.all([
      twice("r1", { copy: clean }),
      twice("r2", { copy: clean, offerType, ...(input.launchMonth ? { launchMonth: input.launchMonth } : {}) }),
      twice("opening", { copy: clean }),
    ]);
    const art = await loadModelArtifact();
    const traits = bookTraits(clean, bucket === "back_end" ? "be" : "fe");
    return { ok: true, analysis: summarizeDraft({ art, bucket, bucketNote, words: wordCount(input.text), answers: { r1, r2, opening }, traits, hasMailMonth: Boolean(input.launchMonth) }) };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "The analysis failed." };
  }
}
