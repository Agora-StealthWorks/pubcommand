/**
 * A realistic sample PromoModelView for tests and development, used until the loader is wired.
 * All names and numbers are samples.
 */
import type { CopyFactor, PromoModelView } from "../view-types";

const factor = (key: string, label: string, group: CopyFactor["group"], value: CopyFactor["value"], status: CopyFactor["status"], direction: CopyFactor["direction"] = 0, gap = false, theme?: string): CopyFactor => ({
  key,
  label,
  group,
  value,
  status,
  direction,
  gap,
  help: `Sample explanation for ${label}.`,
  ...(theme ? { theme } : {}),
});

const scale = (level: number) => ({ kind: "scale" as const, level, max: 3 });

export const SAMPLE_FACTORS: CopyFactor[] = [
  factor("hook", "Hook: one surprising, specific detail", "opening", scale(3), "held", 1),
  factor("feels_new", "Feels new", "opening", scale(2), "held", 1, true),
  factor("one_idea_opening", "One idea", "opening", scale(1), "held", 1, true),
  factor("four_us", "Four U's headline", "opening", scale(3), "held", 1),
  factor("lead_fits_awareness", "Lead type fits awareness", "opening", scale(2), "held", 1),
  factor("lead_type", "Lead type", "opening", { kind: "category", label: "Secret" }, "not_held"),
  factor("lead_one_idea", "One idea through the lead", "lead", scale(1), "unproven"),
  factor("one_belief", "One belief", "idea", scale(3), "held", 1),
  factor("open_loop", "Open loop to keep reading", "idea", scale(3), "held", 1),
  factor("mechanism", "Mechanism explained", "idea", scale(2), "unproven"),
  factor("villain", "Villain", "idea", scale(1), "unproven"),
  factor("new_service", "Brand-new service, not a re-offer", "construction", { kind: "yes_no", yes: true }, "held", 1),
  factor("access_power", "Access to powerful people", "construction", scale(3), "held", 1),
  factor("counted_picks", "Counted set of picks about to move", "construction", scale(2), "held", 1, true),
  factor("money_pool", "Headline leads with a money-pool size", "construction", scale(0), "reversed", -1),
  factor("two_ideas", "Two ideas in the lead", "construction", scale(2), "held", -1),
  factor("interest_rising", "Interest in the topic rising", "timing", scale(2), "held", 1, true),
  factor("catalyst", "Real scheduled catalyst", "timing", scale(3), "back_end_rule", 1),
  factor("saturated", "Topic already saturated", "timing", scale(1), "unproven"),
  factor("proof_amount", "Proof amount", "proof_offer_close", scale(2), "no_effect_in_product"),
  factor("offer_value", "Offer value / price justified", "proof_offer_close", scale(2), "no_effect_in_product"),
  factor("guarantee", "Guarantee", "proof_offer_close", scale(3), "no_effect_in_product"),
  factor("you_rate", '"You" per 100 words', "traits", { kind: "count", value: 4.1 }, "unproven", 0, false, "Readability"),
  factor("sentence_length", "Avg sentence length", "traits", { kind: "count", value: 13, unit: "words" }, "unproven", 0, false, "Readability"),
  factor("outside_sources", "Named outside sources", "traits", { kind: "count", value: 9 }, "unproven", 0, false, "Proof and credibility"),
  factor("reader_questions", "10 reader questions answered, in order", "traits", { kind: "category", label: "8 of 10" }, "unproven", 0, false, "Reader questions"),
];

export const SAMPLE_VIEW: PromoModelView = {
  promoId: "sample-promo",
  headline: {
    eyebrow: "URGENT: The biggest IPO wave since 1999 starts this spring",
    headline: 'The $2 "Pre-IPO Pass" Wall Street Doesn\'t Want You to Have',
    subhead: "Dr. Mark Skousen reveals how ordinary investors can own a piece of the next mega-listing before it hits the market.",
  },
  bucket: "front_end",
  product: "Forecasts & Strategies",
  creativeCode: "SKO IPO - 1",
  codes: [
    { kind: "creative", code: "SKO IPO - 1" },
    { kind: "list", code: "XSKOV510" },
  ],
  breakdown: {
    about: "A coming wave of private-company IPOs, and how ordinary investors can get in before the listing pop.",
    bigIdea: '"Pre-IPO access" once reserved for insiders is now open to regular investors.',
    mechanism: "Buy listed firms holding stakes in coming IPOs",
    expert: "Dr. Mark Skousen, economist (claims as stated)",
    product: "Forecasts & Strategies · monthly",
    price: "$49/yr · anchor $99",
    payment: "One payment, auto-renew",
    premiums: ["#1 pre-IPO stock", "IPO calendar", '"the $2 stake"'],
    guarantee: "90-day full refund, keep the reports",
    urgency: "Named spring IPO window; price-lock",
    teased: { what: "One listed holding company", guess: "A venture holding company with pre-IPO stakes", confidence: "medium" },
    editedByStaff: false,
  },
  prediction: {
    id: "pred-1",
    scoredAt: "2026-11-30T15:04:00.000Z",
    modelVersion: "v1",
    band: "high",
    percentile: 0.81,
    bucket: "front_end",
    mode: "full",
    parts: [
      { key: "copy", label: "Copy", percentile: 0.71, detail: "4 readings" },
      { key: "product_average", label: "Product avg", percentile: 0.66, detail: "Forecasts & Strategies, 31 promos" },
      { key: "head_to_head", label: "Head-to-head", percentile: 0.75, detail: "3 / 12 vs past promos" },
    ],
    late: false,
    backtest: true,
    versionLabel: "Legal final",
    result: { pullRank: 0.93, measuredAt: "2025-04-15T00:00:00.000Z", landedInBand: true },
  },
  factors: SAMPLE_FACTORS,
  versions: [
    { id: "v-alt", label: "Alt lead test", status: "retired", source: "docx", wordCount: 7900, pageCount: null, isPrimary: false, mailMonth: "2025-04", createdAt: "2025-04-02T00:00:00.000Z", predictionBand: "middle" },
    { id: "v-draft1", label: "Draft v1", status: "retired", source: "docx", wordCount: 8800, pageCount: null, isPrimary: false, mailMonth: null, createdAt: "2025-01-10T00:00:00.000Z", predictionBand: null },
    { id: "v-legal", label: "Legal final", status: "live", source: "pdf", wordCount: 8400, pageCount: 24, isPrimary: true, mailMonth: "2025-03", createdAt: "2025-02-12T00:00:00.000Z", predictionBand: "high" },
    { id: "v-new", label: "New draft", status: "draft", source: "paste", wordCount: 8100, pageCount: null, isPrimary: false, mailMonth: "2027-02", createdAt: "2026-11-30T14:00:00.000Z", predictionBand: null },
  ],
  scoring: { state: "running", step: "Reading the copy… 2 of 4", startedAt: "2026-11-30T14:01:00.000Z" },
  canScore: true,
};
