/**
 * How each reading's input is cut from a promo's cleaned copy. These follow the testbed scripts that built
 * the stored answers, so new answers stay comparable with them:
 * - full reading (r1): `mkfull.py`, whole text, or first 9,000 + last 5,000 words when over 14,000;
 * - second reading (r2) and head-to-head: `mkex.py`, first 1,800 words and (only when the promo has more than
 *   2,900 words) the last 900, whitespace collapsed;
 * - opening reading: `mkblind.py`, markdown marks removed, whitespace collapsed, first 170 words;
 * - true lead (candidate): new, first 800-1,000 words ending at the first subhead or section break after word 800.
 * Word counts use Python's `str.split()` rule: runs of whitespace separate words.
 */

/** The words of a text, split the way Python's `str.split()` splits. */
export function words(text: string): string[] {
  return text.split(/\s+/).filter(Boolean);
}

export const FULL_LIMIT_WORDS = 14000;
export const FULL_HEAD_WORDS = 9000;
export const FULL_TAIL_WORDS = 5000;
export const FULL_OMITTED_MARK = "[... middle of promo omitted for length ...]";

/** Full-reading input: the cleaned copy unchanged, or first 9,000 + last 5,000 words when longer than 14,000. */
export function fullReadingText(copy: string): { text: string; truncated: boolean; words: number } {
  const w = words(copy);
  if (w.length <= FULL_LIMIT_WORDS) return { text: copy, truncated: false, words: w.length };
  const text = `${w.slice(0, FULL_HEAD_WORDS).join(" ")}\n\n${FULL_OMITTED_MARK}\n\n${w.slice(-FULL_TAIL_WORDS).join(" ")}`;
  return { text, truncated: true, words: w.length };
}

export const R2_OPENING_WORDS = 1800;
export const R2_CLOSING_WORDS = 900;
/** mkex.py adds the closing only when the promo is longer than this. */
export const R2_CLOSING_MIN_WORDS = 2900;

export type LeadCloseExcerpt = { opening: string; closing: string };

/** Lead-and-close excerpt (second reading, head-to-head): first 1,800 words, and the last 900 when the promo has over 2,900. */
export function leadCloseExcerpt(copy: string): LeadCloseExcerpt {
  const w = words(copy);
  const opening = w.slice(0, R2_OPENING_WORDS).join(" ");
  const closing = w.length > R2_CLOSING_MIN_WORDS ? w.slice(-R2_CLOSING_WORDS).join(" ") : "";
  return { opening, closing };
}

export type OfferType = "front-end" | "back-end";

/** The offer-type label the testbed wrote into each excerpt file. */
export const OFFER_TYPE_LABEL: Record<OfferType, string> = {
  "front-end": "front-end (low-price entry offer to new readers)",
  "back-end": "back-end (high-price offer, mostly to existing customers)",
};

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "2025-11" → "November 2025" (Python's `%B %Y`). Throws on anything else, so free text can never ride in a month. */
export function monthLabel(launchMonth: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(launchMonth);
  const month = m ? Number(m[2]) : 0;
  if (!m || month < 1 || month > 12) throw new Error(`Launch month must look like 2025-11, got "${launchMonth}".`);
  return `${MONTHS[month - 1]} ${m[1]}`;
}

/**
 * One excerpt laid out exactly like the testbed's `ex/promo_NNN.txt` files. Without a launch month (a draft
 * with none entered) the LAUNCH MONTH line says so; the timeliness answers are then dropped by the caller. With no
 * offer type (allowed only for head-to-head groups) the OFFER TYPE line is left out.
 */
export function excerptFileText(excerpt: LeadCloseExcerpt, offerType: OfferType | undefined, launchMonth?: string): string {
  const month = launchMonth ? monthLabel(launchMonth) : "unknown";
  const offerLine = offerType ? `OFFER TYPE: ${OFFER_TYPE_LABEL[offerType]}\n` : "";
  return `LAUNCH MONTH: ${month}\n${offerLine}\n--- OPENING (first ~1800 words) ---\n${excerpt.opening}\n\n--- CLOSING (last ~900 words) ---\n${excerpt.closing}\n`;
}

export const OPENING_WORDS = 170;

/** Opening-reading input (`opener()` in mkblind.py): markdown marks become spaces, whitespace collapses, first 170 words. */
export function openingText(copy: string, n = OPENING_WORDS): string {
  const t = copy.replace(/[#*_>|`]+/g, " ").replace(/\s+/g, " ").trim();
  return words(t).slice(0, n).join(" ");
}

export const LEAD_MIN_WORDS = 800;
export const LEAD_MAX_WORDS = 1000;

/** A line that starts a new section: a markdown heading, a bold-only line, a short title-like line, or a rule. */
export function isSectionBreak(line: string): boolean {
  const t = line.trim();
  if (!t) return false;
  if (/^#{1,6}\s+\S/.test(t)) return true;
  if (/^(?:[-*_=~•·]\s*){3,}$/.test(t)) return true;
  if (/^\*\*[^*\n]{3,120}\*\*:?$/.test(t) || /^__[^_\n]{3,120}__:?$/.test(t)) return true;
  const plain = t.replace(/[*_#]/g, "").trim();
  const n = words(plain).length;
  // An all-caps line of 2-14 words ("THE PROOF IS IN", "HOW TO CLAIM YOUR COPY").
  if (n >= 2 && n <= 14 && /[A-Z]/.test(plain) && plain === plain.toUpperCase() && /^[A-Z0-9]/.test(plain)) return true;
  // A short title-case line with no sentence ending (the lessons.py subhead rule: 15-80 characters, no . ! ?).
  if (/^[A-Z][^.!?\n]{15,80}$/.test(plain) && !/[,;:]$/.test(plain) && n <= 14) return true;
  return false;
}

export type LeadSplit = {
  lead: string;
  words: number;
  /** "break": stopped at a subhead/section break after word 800; "cap": cut at 1,000 words; "end": the promo ended first. */
  endedAt: "break" | "cap" | "end";
};

/**
 * The true lead (CANDIDATE reading): from the start to the first subhead or section break that begins after
 * word 800, capped at 1,000 words. Needs the copy with its line breaks (cleaned, not collapsed). The result is
 * whitespace-collapsed like the other excerpts.
 */
export function splitLead(copy: string, min = LEAD_MIN_WORDS, max = LEAD_MAX_WORDS): LeadSplit {
  const out: string[] = [];
  for (const line of copy.split(/\r?\n/)) {
    if (out.length >= min && isSectionBreak(line)) return { lead: out.join(" "), words: out.length, endedAt: "break" };
    out.push(...words(line));
    if (out.length >= max) {
      const cut = out.slice(0, max);
      return { lead: cut.join(" "), words: cut.length, endedAt: "cap" };
    }
  }
  return { lead: out.join(" "), words: out.length, endedAt: "end" };
}
