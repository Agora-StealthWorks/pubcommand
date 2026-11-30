/**
 * Promo Model v1: the rules list (what held up and what did not), as data.
 *
 * Source: the testbed's MODEL_SPEC.md §9 (held within product, held on later promos, back-end specific, did not hold)
 * and §13 (timing answers). r is the testbed's Spearman correlation with same-list pull rank; n the promos behind it.
 * The monthly promo-model.brain job writes one Master Brain note per rule and adds the live evidence from promos
 * scored before mailing (tracking.ts ruleEvidence). The Promo record's Copy factors tab tags each reader answer with
 * ruleForAnswerKey().
 *
 * Answer keys are the reader answer keys stored in promo_readings.answers: r1 (full reading, RUBRIC.md: l_hook,
 * one_belief…), r2 (second reading, RUBRIC2.md: x_*, t_*), opening (first ~170 words: hook, new, one…) and the timing
 * re-read (RUBRIC3.md: m_*). The first key is the one live evidence is measured on.
 *
 * Pure: no database, no imports. Never import this from the readers folder: rules are outcome-derived.
 */

/** within_product: after removing each product's average; across: all promos; back_end / front_end: that bucket only. */
export type RuleScope = "within_product" | "across" | "back_end" | "front_end";

export type RuleStatus = "held" | "not_held" | "reversed" | "unproven" | "retired";

export type RuleGroup = "held_within_product" | "held_later_promos" | "back_end" | "not_held" | "timing" | "market";

export type PromoRule = {
  /** Stable id: the Brain note key is promo-model:rule:<id>. */
  id: string;
  /** Plain-language title, phrased as advice where the rule held. */
  title: string;
  group: RuleGroup;
  /** Reader answer keys this rule reads. Empty when the rule is not about the copy (market direction). */
  answerKeys: string[];
  scope: RuleScope;
  /** Testbed correlation with pull rank (negative: more of it, worse results). null when only "about zero" is known. */
  r: number | null;
  n: number;
  status: RuleStatus;
  source: string;
  /** Extra evidence in plain words. */
  note?: string;
};

const SPEC9 = "MODEL_SPEC §9 (testbed, 158 promos, Nov 2026)";
const SPEC13 = "MODEL_SPEC §13 (timing re-read, Nov 2026)";
/** Two independent readings agree; within the same product (products with at least 3 promos). */
const WITHIN = 128;
const ALL = 158;
const BACK_END = 77;

export const RULES: readonly PromoRule[] = [
  // Held within the same product: the full reading (r1) and the opening reading agree.
  { id: "hook", title: "Put a hook in the lead: one surprising, specific detail a reader would repeat", group: "held_within_product", answerKeys: ["l_hook", "hook"], scope: "within_product", r: 0.33, n: WITHIN, status: "held", source: SPEC9 },
  { id: "feels-new", title: "Make the lead feel new: something the reader has not seen before", group: "held_within_product", answerKeys: ["l_new", "new"], scope: "within_product", r: 0.3, n: WITHIN, status: "held", source: SPEC9 },
  { id: "four-us", title: "Write the headline on the Four U's (urgent, unique, useful, ultra-specific)", group: "held_within_product", answerKeys: ["l_fouru"], scope: "within_product", r: 0.28, n: WITHIN, status: "held", source: SPEC9 },
  { id: "lead-fit", title: "Pick a lead type that fits how aware the reader already is", group: "held_within_product", answerKeys: ["lead_fit"], scope: "within_product", r: 0.25, n: WITHIN, status: "held", source: SPEC9 },
  { id: "one-belief", title: "Sell one belief that can be said in one sentence", group: "held_within_product", answerKeys: ["one_belief"], scope: "within_product", r: 0.24, n: WITHIN, status: "held", source: SPEC9 },
  { id: "open-loop", title: "Open a loop the reader must keep reading to close", group: "held_within_product", answerKeys: ["l_curiosity"], scope: "within_product", r: 0.23, n: WITHIN, status: "held", source: SPEC9 },
  { id: "one-idea", title: "One idea in the lead, not several competing ones", group: "held_within_product", answerKeys: ["l_one", "one"], scope: "within_product", r: 0.23, n: WITHIN, status: "held", source: SPEC9 },

  // Held on later promos: questions proposed from promos launched before 1 Jul 2025, tested on later ones.
  { id: "new-to-own", title: "Launch a brand-new service or a top tier, not a re-offer", group: "held_later_promos", answerKeys: ["x_new_to_own"], scope: "across", r: 0.41, n: ALL, status: "held", source: SPEC9 },
  { id: "power-access", title: "Give the reader access to powerful people or a closed-door room", group: "held_later_promos", answerKeys: ["x_power_access"], scope: "across", r: 0.36, n: ALL, status: "held", source: SPEC9 },
  { id: "pending-picks", title: "Build on a counted set of specific picks about to move", group: "held_later_promos", answerKeys: ["x_specific_pending_play"], scope: "across", r: 0.23, n: ALL, status: "held", source: SPEC9 },
  { id: "one-pick", title: "Hand over one definite pick", group: "held_later_promos", answerKeys: ["x_done_for_you"], scope: "across", r: 0.16, n: ALL, status: "held", source: SPEC9, note: "+0.22 within the same product." },
  { id: "rising-topic", title: "Pick a topic whose interest is rising at launch", group: "held_later_promos", answerKeys: ["t_rising"], scope: "across", r: 0.25, n: ALL, status: "held", source: SPEC9 },

  // Back-end specific (judged on sales).
  { id: "be-teach-yourself", title: "Back-end: teach-yourself or academy framing hurts", group: "back_end", answerKeys: ["x_teach_method"], scope: "back_end", r: -0.42, n: BACK_END, status: "held", source: SPEC9 },
  { id: "be-win-count-guarantee", title: "Back-end: a guarantee promising a number of winning trades hurts", group: "back_end", answerKeys: ["x_win_count_guarantee"], scope: "back_end", r: -0.36, n: BACK_END, status: "held", source: SPEC9 },
  { id: "be-effort", title: "Back-end: asking the reader for effort (trading, screen time, learning a method) hurts", group: "back_end", answerKeys: ["x_effort"], scope: "back_end", r: -0.28, n: BACK_END, status: "held", source: SPEC9 },
  { id: "be-percent-headline", title: "Back-end: a percent-gain headline hurts", group: "back_end", answerKeys: ["x_pct_headline"], scope: "back_end", r: -0.25, n: BACK_END, status: "held", source: SPEC9 },
  { id: "be-plain-shares", title: "Back-end: plain share-buying helps (over options or fast trading)", group: "back_end", answerKeys: ["x_plain_shares"], scope: "back_end", r: 0.27, n: BACK_END, status: "held", source: SPEC9 },

  // Did not hold, or reversed.
  { id: "lead-type-alone", title: "The lead type by itself (offer, promise, secret, story…) does not predict results", group: "not_held", answerKeys: ["lead_type", "type"], scope: "within_product", r: null, n: WITHIN, status: "not_held", source: SPEC9 },
  { id: "proof-score", title: "More proof does not separate winners within a product", group: "not_held", answerKeys: ["proof_amount", "proof_variety"], scope: "within_product", r: null, n: WITHIN, status: "not_held", source: SPEC9, note: "About zero." },
  { id: "offer-score", title: "Offer clarity and value-stack scores do not separate winners within a product", group: "not_held", answerKeys: ["offer_value", "offer_clarity"], scope: "within_product", r: null, n: WITHIN, status: "not_held", source: SPEC9, note: "About zero." },
  { id: "guarantee-score", title: "Guarantee strength does not separate winners within a product", group: "not_held", answerKeys: ["guarantee"], scope: "within_product", r: null, n: WITHIN, status: "not_held", source: SPEC9, note: "About zero." },
  { id: "cta-score", title: "Call-to-action scores do not separate winners within a product", group: "not_held", answerKeys: ["cta"], scope: "within_product", r: null, n: WITHIN, status: "not_held", source: SPEC9, note: "About zero." },
  { id: "money-pool-headline", title: "A headline that leads with the size of a money pool did worse, not better", group: "not_held", answerKeys: ["x_scale_headline"], scope: "across", r: -0.2, n: ALL, status: "reversed", source: SPEC9 },
  { id: "disguised-asset", title: "Hiding the asset class behind a new name did worse, not better", group: "not_held", answerKeys: ["x_category_disguised"], scope: "across", r: -0.18, n: ALL, status: "reversed", source: SPEC9 },

  // Timing answers (§13): signal in one re-read, not yet tested on later promos.
  { id: "be-real-catalyst", title: "Back-end: tie the pitch to a real, scheduled catalyst", group: "timing", answerKeys: ["m_catalyst"], scope: "back_end", r: 0.29, n: BACK_END, status: "unproven", source: SPEC13 },
  { id: "be-mood-fit", title: "Back-end: fit the pitch to the market mood of the month", group: "timing", answerKeys: ["m_market_fit"], scope: "back_end", r: 0.26, n: BACK_END, status: "unproven", source: SPEC13 },
  { id: "be-contrarian", title: "Back-end: going against the market mood hurt", group: "timing", answerKeys: ["m_contrarian"], scope: "back_end", r: -0.23, n: BACK_END, status: "unproven", source: SPEC13 },
  { id: "fe-reader-need", title: "Front-end: write about what readers most wanted that month", group: "timing", answerKeys: ["m_need"], scope: "front_end", r: 0.26, n: 81, status: "unproven", source: SPEC13 },

  // Not about the copy.
  {
    id: "market-direction",
    title: "Market direction alone (S&P 500 over the prior 1, 3 or 12 months) does not predict pull",
    group: "market",
    answerKeys: [],
    scope: "across",
    r: null,
    n: 682,
    status: "not_held",
    source: SPEC13,
    note: "About zero on the front end, +0.09 to +0.13 on the back end.",
  },
];

export const RULE_GROUP_LABELS: Record<RuleGroup, string> = {
  held_within_product: "Held within the same product",
  held_later_promos: "Held on later promos",
  back_end: "Back-end specific",
  not_held: "Did not hold or reversed",
  timing: "Timing answers (not yet confirmed)",
  market: "Market conditions",
};

export const RULE_STATUS_LABELS: Record<RuleStatus, string> = {
  held: "Held",
  not_held: "Not held",
  reversed: "Reversed",
  unproven: "Unproven",
  retired: "Retired",
};

export const RULE_SCOPE_LABELS: Record<RuleScope, string> = {
  within_product: "within product",
  across: "across products",
  back_end: "back-end",
  front_end: "front-end",
};

const BY_KEY: ReadonlyMap<string, PromoRule> = (() => {
  const map = new Map<string, PromoRule>();
  for (const rule of RULES) for (const key of rule.answerKeys) if (!map.has(key)) map.set(key, rule);
  return map;
})();

/**
 * The rule a reader answer belongs to, for tagging a copy factor ("held", "reversed"…). Accepts a bare key
 * (`l_hook`) or one prefixed with its part (`r1.l_hook`, `opening:hook`). Unknown keys give null.
 */
export function ruleForAnswerKey(key: string): PromoRule | null {
  const bare = key.trim().replace(/^[a-z0-9]+[.:]/i, "");
  return BY_KEY.get(bare) ?? BY_KEY.get(key.trim()) ?? null;
}

export function ruleById(id: string): PromoRule | null {
  return RULES.find((rule) => rule.id === id) ?? null;
}

/** "+0.33", "−0.42", "~0". */
export function formatR(r: number | null): string {
  if (r === null || !Number.isFinite(r)) return "~0";
  const fixed = Math.abs(r).toFixed(2);
  return r < 0 ? `−${fixed}` : `+${fixed}`;
}

/** One month of live evidence on a rule (from promos scored before mailing). */
export type RuleHistoryPoint = { month: string; r: number | null; n: number };

/** Near zero: what retires a rule. */
export const RETIRE_NEAR_ZERO = 0.05;
/** Two quarters of monthly checks. */
export const RETIRE_MONTHS = 6;
/** Live evidence needs this many measured promos to count. */
export const RULE_MIN_N = 30;

/**
 * A rule's status now: the testbed status, unless its live correlation has been near zero (|r| < 0.05 on at least
 * 30 measured promos) for the last two quarters of monthly checks, which retires it (Instructions, Retraining).
 * A retired rule stays retired only while the evidence stays near zero: it is recomputed each month.
 */
export function ruleStatusNow(rule: PromoRule, history: readonly RuleHistoryPoint[]): RuleStatus {
  if (rule.status === "not_held" || rule.answerKeys.length === 0) return rule.status;
  const recent = [...history].sort((a, b) => a.month.localeCompare(b.month)).slice(-RETIRE_MONTHS);
  if (recent.length < RETIRE_MONTHS) return rule.status;
  const nearZero = recent.every((point) => point.n >= RULE_MIN_N && point.r !== null && Math.abs(point.r) < RETIRE_NEAR_ZERO);
  return nearZero ? "retired" : rule.status;
}
