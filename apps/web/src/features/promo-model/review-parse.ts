/**
 * The promo record's headline and breakdown, read from the written review's sections (HEADLINE, OFFER, TEASE,
 * INTEL). Pure. The review never feeds the prediction: these only describe the promo for people and search.
 */
import { parseHeadline, parseIntel, parseOffer, parseTease } from "../../../../../modules/promo-studio/parse";
import type { SectionKey } from "../../../../../modules/promo-studio/sections";
import type { PromoBreakdown, PromoModelView } from "./view-types";

type Sections = Partial<Record<SectionKey, string>>;

const NONE = /^(none|n\/a|not stated|not given|not mentioned|unknown|—|-|–)\.?$/i;

/** Trimmed text, or null for empty and "None"-style answers. */
export function clean(value: string | null | undefined): string | null {
  const v = value?.replace(/\s+/g, " ").trim() ?? "";
  return v && !NONE.test(v) ? v : null;
}

/** Eyebrow, headline and subhead from the review's HEADLINE section. */
export function headlineFromSections(sections: Sections | null | undefined): PromoModelView["headline"] {
  const h = parseHeadline(sections?.HEADLINE ?? "");
  return { eyebrow: clean(h.eyebrow), headline: clean(h.headline), subhead: clean(h.subhead) };
}

/** "<guess> — <reasoning>" → the guess alone. */
function guessOnly(line: string): string | null {
  return clean(line.split(/\s+(?:—|–|-{1,2})\s+/)[0]?.replace(/^["“”']+|["“”']+$/g, ""));
}

/**
 * The promo breakdown from the review: offer facts from OFFER, the expert and mechanism from INTEL, the tease
 * from TEASE. Null when the review has none of them. `editedByStaff` is always false here.
 */
export function breakdownFromSections(sections: Sections | null | undefined): PromoBreakdown | null {
  if (!sections || (!sections.OFFER && !sections.TEASE && !sections.INTEL)) return null;
  const offer = parseOffer(sections.OFFER ?? "");
  const tease = parseTease(sections.TEASE ?? "");
  const intel = parseIntel(sections.INTEL ?? "");
  const product = clean(offer.product) ?? clean(intel?.product?.name);
  const whatItIs = clean(offer.whatItIs);
  const promise = clean(intel?.product?.promise);
  const topics = (intel?.topics ?? []).map((t) => clean(t)).filter((t): t is string => Boolean(t));
  const about = promise ?? (whatItIs && product ? `${product}: ${whatItIs}` : (whatItIs ?? (topics.length ? topics.slice(0, 3).join(", ") : null)));
  const premiums = offer.premiums.map((p) => clean(p)).filter((p): p is string => Boolean(p));
  const out: PromoBreakdown = {
    about,
    bigIdea: clean(offer.bigIdea),
    mechanism: clean(intel?.product?.mechanism),
    expert: clean(intel?.expert?.name),
    product,
    price: clean(offer.prices),
    payment: clean(offer.paymentOptions),
    premiums,
    guarantee: clean(offer.guarantee),
    urgency: clean(offer.urgency),
    teased: tease.present && clean(tease.subject) ? { what: clean(tease.subject)!, guess: tease.guesses[0] ? guessOnly(tease.guesses[0]) : null, confidence: tease.confidence } : null,
    editedByStaff: false,
  };
  const filled = Object.entries(out).some(([k, v]) => k !== "editedByStaff" && (Array.isArray(v) ? v.length > 0 : v !== null));
  return filled ? out : null;
}

/** A stored `promos.breakdown` value as a PromoBreakdown, or null when it is not one. */
export function readBreakdown(value: unknown): PromoBreakdown | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  const s = (key: string) => (typeof v[key] === "string" ? clean(v[key] as string) : null);
  const t = v.teased && typeof v.teased === "object" ? (v.teased as Record<string, unknown>) : null;
  const conf = t?.confidence === "high" || t?.confidence === "medium" || t?.confidence === "low" ? t.confidence : null;
  return {
    about: s("about"),
    bigIdea: s("bigIdea"),
    mechanism: s("mechanism"),
    expert: s("expert"),
    product: s("product"),
    price: s("price"),
    payment: s("payment"),
    premiums: Array.isArray(v.premiums) ? v.premiums.filter((p): p is string => typeof p === "string" && p.trim().length > 0) : [],
    guarantee: s("guarantee"),
    urgency: s("urgency"),
    teased: t && typeof t.what === "string" && t.what.trim() ? { what: t.what.trim(), guess: typeof t.guess === "string" ? clean(t.guess) : null, confidence: conf } : null,
    editedByStaff: v.editedByStaff === true,
  };
}
