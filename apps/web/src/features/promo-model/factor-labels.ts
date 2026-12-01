/**
 * Copy factors for the promo record page: every blind-reader answer (full reading, second reading, opening
 * reading) and every counted trait, labelled and grouped, with what testing found about it and its ⓘ explanation
 * (factor-help.ts).
 *
 * What testing found ("held", "reversed", "unproven"...) comes from ONE function, `factorRule`, which reads the
 * rules list (rules.ts `ruleForAnswerKey`). Tests can pass their own `rule` to `buildFactors`. The rules and the
 * top-third levels are results-derived: they are only shown to staff and never reach a reader or judge.
 */
import type { TopThird } from "./artifacts";
import { factorHelp, HIDDEN_TRAITS, IN_THE_SCORE, TRAIT_HELP } from "./factor-help";
import { QUESTIONS, type Question } from "./readers/rubrics";
import { ruleForAnswerKey } from "./rules";
import type { CopyFactor, RuleStatus } from "./view-types";

type Group = CopyFactor["group"];
export type FactorPart = "r1" | "r2" | "opening" | "traits";

/** label, group per answer key: `<part>.<key>`. */
const LABELS: Record<string, [string, Group]> = {
  // Opening reading (first ~170 words)
  "opening.new": ["Opening feels new", "opening"],
  "opening.one": ["Opening is about one thing", "opening"],
  "opening.hook": ["Hook in the opening", "opening"],
  "opening.spec": ["Specific opening", "opening"],
  "opening.event": ["Opening ties to an event", "opening"],
  "opening.emo": ["Emotion in the opening", "opening"],
  "opening.cred": ["Credibility in the opening", "opening"],
  "opening.big": ["Big promise in the opening", "opening"],
  "opening.topic": ["Topical opening", "opening"],
  "opening.type": ["Lead type (opening)", "opening"],
  "opening.fmt": ["Format (opening)", "opening"],
  "opening.gut": ["Overall feel of the opening (1-10)", "opening"],
  // Full reading: the lead
  "r1.l_new": ["Lead feels new", "lead"],
  "r1.l_one": ["Lead is about one thing", "lead"],
  "r1.l_hook": ["Hook in the lead", "lead"],
  "r1.l_specific": ["Specific lead", "lead"],
  "r1.l_event": ["Lead ties to an event", "lead"],
  "r1.l_emotion": ["Emotion in the lead", "lead"],
  "r1.l_cred": ["Credibility in the lead", "lead"],
  "r1.l_big": ["Big promise in the lead", "lead"],
  "r1.l_topical": ["Topical lead", "lead"],
  "r1.l_curiosity": ["Curiosity in the lead", "lead"],
  "r1.l_fouru": ["Four U's in the lead", "lead"],
  "r1.lead_type": ["Lead type", "lead"],
  "r1.lead_fit": ["Lead type fits the reader's awareness", "lead"],
  "r1.awareness": ["Reader awareness assumed (1-5)", "lead"],
  "r1.emotion": ["Main emotion", "lead"],
  "r1.overall_lead": ["Overall lead (1-10)", "lead"],
  // Idea and belief
  "r1.big_idea": ["Big idea", "idea"],
  "r1.one_belief": ["Sells one belief", "idea"],
  "r1.mechanism": ["Clear mechanism", "idea"],
  "r1.different": ["Different from other promos", "idea"],
  "r1.new_opportunity": ["New opportunity", "idea"],
  "r1.villain": ["A villain", "idea"],
  "r1.promise_size": ["Size of the promise", "idea"],
  "r1.promise_believable": ["Believable promise", "idea"],
  "r2.x_real_noun": ["Names a real thing", "idea"],
  "r2.x_category_disguised": ["Asset class disguised", "idea"],
  "r2.x_power_access": ["Access to power", "idea"],
  "r2.x_money_already_in": ["Money already flowing in", "idea"],
  "r2.x_boom_parallel": ["Parallel with a past boom", "idea"],
  "r2.x_locked_out_now_open": ["Was locked out, now open", "idea"],
  "r2.x_outside_world": ["Tied to the outside world", "idea"],
  "r2.x_recent_enabler": ["A recent enabler", "idea"],
  "r2.x_partisan": ["Partisan angle", "idea"],
  "r2.x_new_to_own": ["A new service to own (not a re-offer)", "idea"],
  // Construction
  "r1.kind": ["Kind of piece", "construction"],
  "r1.format": ["Format", "construction"],
  "r1.n_alt_leads": ["Number of alternative leads", "construction"],
  "r1.story": ["Story", "construction"],
  "r1.voice": ["Voice", "construction"],
  "r1.reader_focus": ["Reader focus", "construction"],
  "r1.benefits_dimensional": ["Benefits made vivid", "construction"],
  "r1.objections": ["Answers objections", "construction"],
  "r1.pull_through": ["Pulls the reader through", "construction"],
  "r1.confusing": ["Confusing passages", "construction"],
  "r1.unbelievable": ["Unbelievable passages", "construction"],
  "r1.boring": ["Boring passages", "construction"],
  "r1.hype": ["Hype", "construction"],
  "r2.x_scale_headline": ["Scale headline", "construction"],
  "r2.x_pct_headline": ["Percent-gain headline", "construction"],
  "r2.x_dollar_payoff": ["Dollar payoff", "construction"],
  "r2.x_effort": ["Effort asked of the reader", "construction"],
  "r2.x_teach_method": ["Teach-yourself framing", "construction"],
  "r2.x_done_for_you": ["Done for you", "construction"],
  "r2.x_specific_pending_play": ["A specific pending play", "construction"],
  "r2.x_plain_shares": ["Plain share-buying", "construction"],
  "r2.x_trade_tempo": ["Trading tempo", "construction"],
  "r2.x_single_public_act": ["One definite pick", "construction"],
  "r2.x_skin_in_game": ["Expert's skin in the game", "construction"],
  "r2.x_low_entry_stake": ["Low entry stake", "construction"],
  // Timing
  "r2.t_known": ["Topic was known at launch", "timing"],
  "r2.t_news": ["In the news at launch", "timing"],
  "r2.t_rising": ["Rising-interest topic", "timing"],
  "r2.t_saturated": ["Saturated topic", "timing"],
  "r2.t_event_real": ["The event is real", "timing"],
  "r2.t_mood_fit": ["Fits the market mood", "timing"],
  "r2.timely": ["Timeliness (1-10)", "timing"],
  // Proof, offer and close
  "r1.proof_amount": ["Amount of proof", "proof_offer_close"],
  "r1.proof_variety": ["Variety of proof", "proof_offer_close"],
  "r1.proof_adjacent": ["Proof next to the claims", "proof_offer_close"],
  "r1.track_record": ["Track record", "proof_offer_close"],
  "r1.testimonials": ["Testimonials", "proof_offer_close"],
  "r1.offer_clarity": ["Clear offer", "proof_offer_close"],
  "r1.offer_value": ["Value of the offer", "proof_offer_close"],
  "r1.price_justified": ["Price justified", "proof_offer_close"],
  "r1.guarantee": ["Guarantee", "proof_offer_close"],
  "r1.urgency_real": ["Real urgency", "proof_offer_close"],
  "r1.cta": ["Call to action", "proof_offer_close"],
  "r1.free_reveal": ["Gives something away free", "proof_offer_close"],
  "r2.x_win_count_guarantee": ["Win-count guarantee", "proof_offer_close"],
  "r2.x_close_on_idea": ["Closes on the idea", "proof_offer_close"],
  // Other
  "r1.recognised": ["Reader recognised the promo", "other"],
  "r1.overall": ["Overall (1-10)", "other"],
  "r2.overall2": ["Overall, second reading (1-10)", "other"],
};


function humanize(key: string): string {
  const s = key.replace(/_/g, " ").trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Label and group of a factor key (`<part>.<answer key>`). */
export function factorLabel(key: string): { label: string; group: Group; theme?: string } {
  const known = LABELS[key];
  if (known) return { label: known[0], group: known[1] };
  const [part, ...rest] = key.split(".");
  const name = rest.join(".");
  if (part === "traits") {
    const help = TRAIT_HELP[name];
    if (help) return { label: help.label, group: "traits", theme: help.theme };
    return { label: humanize(name.replace(/^[A-Z][a-z]?_/, "")), group: "traits" };
  }
  return { label: humanize(name), group: "other" };
}

export type FactorRule = { status: RuleStatus; direction: -1 | 0 | 1 };

const UNPROVEN: FactorRule = { status: "unproven", direction: 0 };

/**
 * What testing found about a factor (`<part>.<answer key>`, part r1 | r2 | opening | traits) in this bucket, from
 * rules.ts. A rule tested only on back-end (or front-end) promos is a "back_end_rule" there and unproven on the
 * other bucket; "did not hold within product" with no measurable effect is "no_effect_in_product". Direction is
 * the sign of the testbed correlation (+1 helps, -1 hurts) for held, reversed and bucket rules; 0 otherwise.
 */
export function factorRule(key: string, bucket: "front_end" | "back_end" | null): FactorRule {
  if (key.startsWith("traits.")) return UNPROVEN;
  const rule = ruleForAnswerKey(key);
  if (!rule) return UNPROVEN;
  const sign: -1 | 0 | 1 = rule.r == null || rule.r === 0 ? 0 : rule.r > 0 ? 1 : -1;
  switch (rule.status) {
    case "held":
      if (rule.scope === "back_end" || rule.scope === "front_end") {
        const ruleBucket = rule.scope === "back_end" ? "back_end" : "front_end";
        if (bucket && bucket !== ruleBucket) return UNPROVEN;
        return { status: "back_end_rule", direction: sign };
      }
      return { status: "held", direction: sign };
    case "reversed":
      return { status: "reversed", direction: sign };
    case "not_held":
      return { status: rule.scope === "within_product" && rule.r == null ? "no_effect_in_product" : "not_held", direction: 0 };
    case "retired":
      return { status: "retired", direction: 0 };
    default:
      return UNPROVEN;
  }
}

const SPEC = new Map<string, Question>();
for (const part of ["r1", "r2", "opening"] as const) for (const q of QUESTIONS[part]) SPEC.set(`${part}.${q.key}`, q);

const round = (v: number, digits = 2) => Math.round(v * 10 ** digits) / 10 ** digits;

function factorValue(key: string, raw: number | string): CopyFactor["value"] | null {
  if (key.startsWith("traits.")) return typeof raw === "number" && Number.isFinite(raw) ? { kind: "count", value: round(raw) } : null;
  const q = SPEC.get(key);
  if (!q || q.kind === "text") return null;
  if (q.kind === "enum") return typeof raw === "string" && raw ? { kind: "category", label: raw } : null;
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n)) return null;
  if (q.min === 0 && q.max === 1) return { kind: "yes_no", yes: n >= 0.5 };
  if (key === "r1.n_alt_leads") return { kind: "count", value: round(n, 1) };
  return { kind: "scale", level: round(n, 1), max: q.max };
}

const numericLevel = (v: CopyFactor["value"]): number | null =>
  v.kind === "scale" ? v.level : v.kind === "count" ? v.value : v.kind === "yes_no" ? (v.yes ? 1 : 0) : null;

/** The "gaps vs top third" test: a held factor (or a back-end rule) where this promo sits on the wrong side of the top third's median. */
export function isGap(rule: FactorRule, level: number | null, top: number | undefined): boolean {
  if (level === null || top === undefined || rule.direction === 0) return false;
  if (rule.status !== "held" && rule.status !== "back_end_rule") return false;
  return rule.direction > 0 ? level < top : level > top;
}

/**
 * Counted traits that only measure typography and layout (bullets, ellipses, ALL CAPS, subheads, parentheses,
 * exclamation marks, commas, paragraph shape). Our promos are videos, read as transcripts, so these say how the
 * transcript was typed, not how the promo was written (with sentence length, transitions and questions, which follow
 * where the transcriber put full stops and question marks). They are hidden from the copy factors writers see. Model
 * v1.2 was refitted without these 16 (its artifact's droppedTraits); v1 predictions were made with them and stay frozen.
 */
export const FORMATTING_TRAITS: ReadonlySet<string> = new Set([
  "traits.B_allcaps", "traits.B_bullets", "traits.B_ellipses", "traits.B_subheads", "traits.B_parens", "traits.B_exclaims",
  "traits.B_commas_per_sent", "traits.H_one_line_paras", "traits.H_para_len", "traits.M_bullet_fascinations",
  "traits.H_sent_len", "traits.H_long_sent_share", "traits.H_short_sent_share", "traits.B_transitions", "traits.B_questions",
  "traits.E_questions_answered",
]);

/**
 * Every factor of one version: averaged reader answers per part (`r1`, `r2`, `opening`) and the counted traits.
 * `topThird` holds the median level of the product's top-third training promos per factor key (or {}).
 */
export function buildFactors(input: {
  answers: Partial<Record<Exclude<FactorPart, "traits">, Record<string, number | string | null | undefined>>>;
  traits: Record<string, number> | null;
  bucket: "front_end" | "back_end" | null;
  topThird?: Record<string, number>;
  rule?: (key: string, bucket: "front_end" | "back_end" | null) => FactorRule;
}): CopyFactor[] {
  const rule = input.rule ?? factorRule;
  const out: CopyFactor[] = [];
  const push = (key: string, raw: number | string | null | undefined) => {
    if (raw === null || raw === undefined) return;
    const value = factorValue(key, raw);
    if (!value) return;
    const r = rule(key, input.bucket);
    const { label, group, theme } = factorLabel(key);
    const help = factorHelp(key, input.bucket) ?? IN_THE_SCORE;
    out.push({ key, label, group, value, status: r.status, direction: r.direction, gap: isGap(r, numericLevel(value), input.topThird?.[key]), help, ...(theme ? { theme } : {}) });
  };
  for (const part of ["opening", "r1", "r2"] as const) {
    const answers = input.answers[part];
    if (!answers) continue;
    for (const q of QUESTIONS[part]) push(`${part}.${q.key}`, answers[q.key]);
  }
  for (const [k, v] of Object.entries(input.traits ?? {})) if (!HIDDEN_TRAITS.has(k) && !FORMATTING_TRAITS.has(`traits.${k}`)) push(`traits.${k}`, v);
  return out;
}


/**
 * The product's own top-third levels for the "gaps" comparison, or null when there is no fair baseline: the product has
 * no top-third row in the training promos, or it has fewer earlier measured promos than the model needs to use its
 * history (`minProductPromos`, the same 3 that makes a prediction "copy only" and shows "too few earlier promos").
 * Never the bucket-wide levels: a gap must be against the named product's own top third.
 */
export function productTopThird(t: TopThird, product: string | null, bucket: "fe" | "be" | null, predictionMode: "full" | "copy_only" | null): { levels: Record<string, number>; n: number } | null {
  if (!product || !bucket || predictionMode === "copy_only") return null;
  const row = t.byProduct[`${product}:${bucket}`];
  if (!row || row.n < t.minProductPromos || Object.keys(row.levels).length === 0) return null;
  return { levels: row.levels, n: row.n };
}
