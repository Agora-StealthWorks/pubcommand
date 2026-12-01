/**
 * The ⓘ explanation of every copy factor on the promo record: why it is assessed (the question the blind reader
 * answers, or what a counted trait counts) and the evidence (held, with its correlation, or not tested on its own).
 * Never a weight: the inputs overlap, so one input's weight is not its importance. One table for the whole page;
 * `factor-help.test.ts` checks every factor has one.
 *
 * Display only, for staff. It reads the rubric text (readers/) and the rules (rules.ts, results-derived), so it must
 * never be imported from the readers folder: the firewall keeps results away from the readers.
 */
import { R1_QUESTIONS, R2_QUESTIONS } from "./readers/rubric-text";
import { OPENING_SYSTEM } from "./readers/rubrics";
import { formatR, ruleForAnswerKey, type PromoRule } from "./rules";

/** "- `key`: question" lines of a rubric → key → question. */
function questionLines(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of text.matchAll(/^- `([a-z0-9_]+)`: (.+)$/gim)) out.set(m[1]!, m[2]!.trim());
  return out;
}

const QUESTION_TEXT: Record<"r1" | "r2" | "opening", Map<string, string>> = {
  r1: questionLines(R1_QUESTIONS),
  r2: questionLines(R2_QUESTIONS),
  opening: questionLines(OPENING_SYSTEM),
};

/** The rubric question a reader answers for `<part>.<key>` (r1, r2, opening), or null. */
export function readerQuestion(key: string): string | null {
  const [part, ...rest] = key.split(".");
  if (part !== "r1" && part !== "r2" && part !== "opening") return null;
  return QUESTION_TEXT[part].get(rest.join(".")) ?? null;
}

/**
 * Counted traits: a plain label, a generic theme and what is counted. Rates are per 1,000 words; "the lead" is the first
 * 700 words, "the opening" the first 150 words and "the close" the last 1,200 words (modules/promo-studio/model/traits.ts).
 */
export const TRAIT_HELP: Record<string, { label: string; theme: string; counts: string }> = {
  H_you_rate: { label: '"You" per 1,000 words', theme: "Readability", counts: 'How often the copy says "you" or "your" per 1,000 words.' },
  H_i_rate: { label: '"I" per 1,000 words', theme: "Readability", counts: 'How often the copy says "I", "me" or "my" per 1,000 words.' },
  H_you_to_i: { label: '"You" compared with "I"', theme: "Readability", counts: 'How much more the copy talks about the reader ("you") than the writer ("I").' },
  H_contractions: { label: "Contractions", theme: "Readability", counts: "Contractions (it's, don't, you'll) per 1,000 words: a sign of a conversational voice." },
  H_sent_len: { label: "Average sentence length", theme: "Readability", counts: "The average number of words per sentence." },
  H_short_sent_share: { label: "Short sentences", theme: "Readability", counts: "The share of sentences of 8 words or fewer." },
  H_long_sent_share: { label: "Long sentences", theme: "Readability", counts: "The share of sentences of 30 words or more." },
  H_word_len: { label: "Average word length", theme: "Readability", counts: "The average length of a word, in letters." },
  H_long_words: { label: "Long words", theme: "Readability", counts: "The share of words with 9 letters or more." },
  H_precise_numbers: { label: "Precise numbers", theme: "Proof and credibility", counts: "The share of numbers that are exact (like 37 or 4.2) rather than rounded (like 50 or 100)." },
  H_numbers: { label: "Numbers", theme: "Proof and credibility", counts: "How many numbers the copy uses per 1,000 words." },
  H_story_lead: { label: "Story phrases in the lead", theme: "Opening", counts: 'Story openers in the lead ("I remember", "years ago", "one morning").' },
  B_transitions: { label: "Transitions", theme: "Readability", counts: 'Sentence starters that pull the reader on ("And", "But", "Now", "Here\'s why") per 1,000 words.' },
  B_questions: { label: "Questions", theme: "Readability", counts: "Question marks per 1,000 words." },
  M_fear: { label: "Fear words", theme: "Emotion", counts: 'Fear words ("crash", "crisis", "warning", "lose") per 1,000 words.' },
  M_greed: { label: "Gain words", theme: "Emotion", counts: 'Gain words ("wealth", "profits", "fortune", "retire") per 1,000 words.' },
  M_emotion_total: { label: "Fear and gain words", theme: "Emotion", counts: "Fear words and gain words together, per 1,000 words." },
  M_fear_share: { label: "Fear compared with gain", theme: "Emotion", counts: "The share of the emotional words that are about fear rather than gain." },
  M_lead_fear: { label: "Fear words in the lead", theme: "Emotion", counts: "How many fear words appear in the lead." },
  M_lead_greed: { label: "Gain words in the lead", theme: "Emotion", counts: "How many gain words appear in the lead." },
  M_named_sources: { label: "Named outside sources", theme: "Proof and credibility", counts: "Well-known outside names (newspapers, banks, universities) per 1,000 words." },
  M_proof_words: { label: "Proof words", theme: "Proof and credibility", counts: 'Proof words ("according to", "data shows", "documented", "evidence") per 1,000 words.' },
  M_credentials: { label: "Credentials", theme: "Proof and credibility", counts: 'Credentials and trust signals ("former", "founder", "track record", "as seen on") per 1,000 words.' },
  M_testimonials: { label: "Quoted testimonials", theme: "Proof and credibility", counts: "Quoted testimonials with a name after them, per 1,000 words." },
  M_guarantee_words: { label: "Guarantee mentions", theme: "Offer and close", counts: 'How often "guarantee" is mentioned, per 1,000 words.' },
  M_guarantee_strong: { label: "Strong guarantee phrases", theme: "Offer and close", counts: 'Strong guarantee phrases in the close ("every penny", "no questions asked", "full refund").' },
  M_guar_days: { label: "Guarantee length (days)", theme: "Offer and close", counts: "The longest guarantee period named in the close, in days." },
  M_premiums: { label: "Bonuses", theme: "Offer and close", counts: 'Bonus and free-report mentions ("bonus", "free report", "special report") per 1,000 words.' },
  M_dimensionalize: { label: "Benefits made vivid", theme: "Persuasion", counts: 'Phrases that make a benefit concrete ("that means", "imagine", "in other words") per 1,000 words.' },
  M_usp: { label: "Uniqueness claims", theme: "Persuasion", counts: 'Uniqueness claims ("the only", "the first", "no one else") per 1,000 words.' },
  C_power_words: { label: "Power words", theme: "Persuasion", counts: 'Power words ("secret", "breakthrough", "shocking", "hidden") per 1,000 words.' },
  C_lead_power: { label: "Power words in the lead", theme: "Opening", counts: "How many power words appear in the lead." },
  C_close_commands: { label: "Commands in the close", theme: "Offer and close", counts: 'Sentences in the close that start with an action ("Click", "Join", "Claim", "Get").' },
  C_what_to_do: { label: '"Here\'s what to do" in the close', theme: "Offer and close", counts: 'Phrases in the close that tell the reader exactly what to do next ("all you have to do", "your next step").' },
  C_who_i_am_early: { label: "Writer introduces himself early", theme: "Opening", counts: 'Whether the writer says who he is in the lead ("My name is…"): 1 yes, 0 no.' },
  Ci_reciprocity: { label: "Gifts and giving", theme: "Persuasion", counts: 'Giving words ("free", "gift", "complimentary", "yours to keep") per 1,000 words.' },
  Ci_commitment: { label: "Agreement and commitment", theme: "Persuasion", counts: 'Phrases that build on what the reader already agrees with ("you already know", "if you believe") per 1,000 words.' },
  Ci_social_proof: { label: "Social proof", theme: "Persuasion", counts: 'Counts of other people ("12,000 readers", "thousands of investors") per 1,000 words.' },
  Ci_authority: { label: "Authority", theme: "Persuasion", counts: 'Authority words ("Dr.", "former", "economist", "hedge fund") per 1,000 words.' },
  Ci_liking: { label: "Liking and kinship", theme: "Persuasion", counts: 'Phrases that make the writer one of the reader\'s own ("folks like you", "everyday Americans", "my family") per 1,000 words.' },
  Ci_scarcity: { label: "Scarcity", theme: "Persuasion", counts: 'Scarcity words ("limited", "deadline", "last chance", "expires") per 1,000 words.' },
  Ci_close_scarcity: { label: "Scarcity in the close", theme: "Offer and close", counts: "How many scarcity words appear in the close." },
  Ci_unity: { label: '"We" and "us"', theme: "Persuasion", counts: 'Togetherness words ("we", "us", "fellow", "together") per 1,000 words.' },
  Ci_because: { label: '"Because"', theme: "Persuasion", counts: 'How often the copy gives a reason with "because", per 1,000 words.' },
  P_open_you: { label: '"You" in the opening', theme: "Opening", counts: 'How many times "you" appears in the opening.' },
  P_open_question: { label: "Questions in the opening", theme: "Opening", counts: "How many questions the opening asks." },
  P_open_mystery: { label: "Mystery in the opening", theme: "Opening", counts: 'Mystery words in the opening ("why", "secret", "hidden", "what if").' },
  P_open_number: { label: "Digits in the opening", theme: "Opening", counts: "How many digits appear in the opening." },
  P_open_threat: { label: "Threat in the opening", theme: "Opening", counts: 'Threat words in the opening ("crash", "warning", "danger").' },
  E_q1_different: { label: "Shows it is different", theme: "Reader questions", counts: 'Answers "Is this different?" ("unlike", "never seen before") per 1,000 words.' },
  E_q2_for_me: { label: "Shows what is in it for the reader", theme: "Reader questions", counts: 'Answers "What\'s in it for me?" ("you could make…") per 1,000 words.' },
  E_q3_real: { label: "Shows it is real", theme: "Reader questions", counts: 'Answers "Is this real?" ("according to", "documented", "proof") per 1,000 words.' },
  E_q4_holding_back: { label: "Shows what holds the reader back", theme: "Reader questions", counts: 'Answers "What\'s holding me back?" ("the real reason", "not your fault") per 1,000 words.' },
  E_q5_blame: { label: "Names who is to blame", theme: "Reader questions", counts: 'Answers "Who is to blame?" ("Wall Street", "elites", "rigged") per 1,000 words.' },
  E_q6_why_now: { label: "Shows why now", theme: "Reader questions", counts: 'Answers "Why now?" ("right now", "deadline", "days away") per 1,000 words.' },
  E_q7_trust: { label: "Shows why to trust the writer", theme: "Reader questions", counts: 'Answers "Can I trust you?" (credentials, track record, "as seen on") per 1,000 words.' },
  E_q8_how_works: { label: "Shows how it works", theme: "Reader questions", counts: 'Answers "How does it work?" ("here\'s how", "step one") per 1,000 words.' },
  E_q9_get_started: { label: "Shows how to get started", theme: "Reader questions", counts: 'Answers "How do I get started?" ("click below", "join today") per 1,000 words.' },
  E_q10_lose: { label: "Shows what the reader could lose", theme: "Reader questions", counts: 'Answers "What do I have to lose?" ("risk-free", "money-back", "guarantee") per 1,000 words.' },
  E_questions_answered: { label: "Reader questions answered", theme: "Reader questions", counts: "How many of the ten reader questions above the copy answers at all (0 to 10)." },
  E_in_order: { label: "Reader questions in order", theme: "Reader questions", counts: "How closely the copy answers the ten reader questions in their natural order (1 = exactly in order)." },
  E_new_opportunity: { label: "New-opportunity words in the lead", theme: "Opening", counts: 'Newness words in the lead ("new", "first-ever", "just announced").' },
  E_one_thing: { label: '"One thing" focus', theme: "Persuasion", counts: 'Phrases that focus on one thing ("one stock", "one move", "single company") per 1,000 words.' },
  E_us_vs_them_lead: { label: "Us against them in the lead", theme: "Opening", counts: "How many blame words (Wall Street, elites, insiders) appear in the lead." },
};

/** Not shown as factors: model plumbing, not copy. */
export const HIDDEN_TRAITS: ReadonlySet<string> = new Set(["is_backend", "log_words"]);

/** The evidence line of a factor that was not tested on its own. No weights: the inputs overlap, so one input's weight is not its importance. */
export const IN_THE_SCORE = "Counts toward the score; not tested on its own.";

function scopeWords(rule: PromoRule): string {
  if (rule.scope === "within_product") return "within the same product";
  if (rule.scope === "back_end") return "among back-end promos";
  if (rule.scope === "front_end") return "among front-end promos";
  return "on promos launched after it was found";
}

/**
 * The evidence behind a factor, from its rule (rules.ts) in this bucket: "Held: +0.33 within the same product" and
 * what that means (more of it goes with better pull; a pattern, not proof that changing a script raises pull: only a
 * split test shows that). Never a weight or an importance number.
 */
export function evidenceText(key: string, bucket: "front_end" | "back_end" | null): string {
  if (key.startsWith("traits.")) return IN_THE_SCORE;
  const rule = ruleForAnswerKey(key);
  if (!rule) return IN_THE_SCORE;
  const r = formatR(rule.r);
  const pull = rule.r != null && rule.r < 0 ? "worse" : "better";
  switch (rule.status) {
    case "held": {
      const bucketRule = rule.scope === "back_end" || rule.scope === "front_end";
      if (bucketRule && bucket && bucket !== rule.scope) {
        return `Held only on ${rule.scope === "back_end" ? "back-end" : "front-end"} promos (${r}). For this promo: counts toward the score; not tested on its own.`;
      }
      return `Held: ${r} ${scopeWords(rule)}. More of it goes with ${pull} pull (on promos the model had not seen).`;
    }
    case "reversed":
      return `Reversed: ${r}. More of it went with worse pull, not better. Counts toward the score.`;
    case "not_held":
      return `Did not hold: about zero${rule.scope === "within_product" ? " within the same product" : ""}. Counts toward the score.`;
    case "unproven":
      return `Counts toward the score; not confirmed on its own yet (early sign ${r} ${scopeWords(rule)}).`;
    case "retired":
      return "Retired: held in testing, then about zero on live promos for two quarters. Counts toward the score.";
    default:
      return IN_THE_SCORE;
  }
}

/** What a factor is: the reader's question, or what a counted trait counts. Null when unknown. */
export function factorWhat(key: string): string | null {
  if (key.startsWith("traits.")) return TRAIT_HELP[key.slice("traits.".length)]?.counts ?? null;
  const q = readerQuestion(key);
  return q ? `The reader is asked: ${q}` : null;
}

/** The full ⓘ text: why it is assessed (what the reader is asked, or what is counted), then the evidence. Null only when the factor is unknown. */
export function factorHelp(key: string, bucket: "front_end" | "back_end" | null): string | null {
  const what = factorWhat(key);
  return what ? `${what} ${evidenceText(key, bucket)}` : null;
}
