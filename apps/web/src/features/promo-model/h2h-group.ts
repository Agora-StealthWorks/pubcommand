/**
 * The head-to-head group for one promo: the product's earlier promos (training-corpus excerpts plus this
 * organization's own scored promos of that product), capped at the most recent 14 others. Pure.
 *
 * FIREWALL (plan §7.2): the training corpus is a RESULTS file. Only its `excerpt`, `product` and `launchMonth`
 * are read here, and each group item is built field by field, so no `pullRank` can ride into a judge request.
 */
import { leadCloseExcerpt, type LeadCloseExcerpt, type OfferType } from "./readers/excerpts";
import type { H2hItem } from "./readers/firewall";

export const H2H_MAX_OTHERS = 14;
export const H2H_MIN_OTHERS = 2;
export const SELF_LABEL = "self";

/** A training-corpus row. Only the fields this file may read are typed; `pullRank` is deliberately absent. */
export type CorpusPromo = { key: string; product: string; bucket: string; launchMonth: string; excerpt: string };
/** One of this organization's own scored promos of the product. */
export type OwnPromo = { id: string; codeKey: string | null; launchMonth: string | null; bucket: "fe" | "be"; cleanCopy: string };

const OPEN = /--- OPENING \(first ~1800 words\) ---\n/;
const CLOSE = /\n*--- CLOSING \(last ~900 words\) ---\n/;

/** A corpus excerpt file ("LAUNCH MONTH: …", "--- OPENING …", "--- CLOSING …") back into its two parts. */
export function parseCorpusExcerpt(text: string): LeadCloseExcerpt {
  const afterOpen = OPEN.test(text) ? text.split(OPEN)[1]! : text;
  const [opening, closing = ""] = afterOpen.split(CLOSE);
  return { opening: opening!.trim(), closing: closing.trim() };
}

const normalizeKey = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, "");
const offerType = (bucket: string): OfferType => (bucket === "be" || bucket === "back_end" ? "back-end" : "front-end");
const validMonth = (m: string | null | undefined): string | undefined => (m && /^\d{4}-(0[1-9]|1[0-2])$/.test(m) ? m : undefined);

export type H2hGroup = { items: H2hItem[]; others: number };

/**
 * Build the group: this promo first (label "self"), then up to 14 earlier promos of the same product and bucket,
 * most recent first. With a launch month, only promos launched before it count. The promo's own code is never
 * one of the others. Returns null when fewer than 2 others exist (no head-to-head).
 */
export function buildH2hGroup(input: {
  self: { cleanCopy: string; launchMonth: string | null; bucket: "fe" | "be"; codeKey: string | null; product: string };
  corpus: readonly CorpusPromo[];
  own: readonly OwnPromo[];
  max?: number;
}): H2hGroup | null {
  const { self } = input;
  if (!self.product) return null;
  const month = validMonth(self.launchMonth);
  const selfKey = self.codeKey ? normalizeKey(self.codeKey) : null;
  type Candidate = { label: string; launchMonth: string | undefined; excerpt: LeadCloseExcerpt };
  const candidates: Candidate[] = [];
  for (const row of input.corpus) {
    if (row.product !== self.product || row.bucket !== self.bucket) continue;
    if (selfKey && normalizeKey(row.key) === selfKey) continue;
    const m = validMonth(row.launchMonth);
    if (month && (!m || m >= month)) continue;
    candidates.push({ label: `corpus:${row.key}`, launchMonth: m, excerpt: parseCorpusExcerpt(row.excerpt) });
  }
  for (const p of input.own) {
    if (p.bucket !== self.bucket || !p.cleanCopy.trim()) continue;
    if (selfKey && p.codeKey && normalizeKey(p.codeKey) === selfKey) continue;
    const m = validMonth(p.launchMonth);
    if (month && (!m || m >= month)) continue;
    candidates.push({ label: `promo:${p.id}`, launchMonth: m, excerpt: leadCloseExcerpt(p.cleanCopy) });
  }
  // Most recent first; promos with no month last.
  candidates.sort((a, b) => (b.launchMonth ?? "").localeCompare(a.launchMonth ?? ""));
  const others = candidates.slice(0, input.max ?? H2H_MAX_OTHERS);
  if (others.length < H2H_MIN_OTHERS) return null;
  const type = offerType(self.bucket);
  const item = (c: Candidate): H2hItem => ({ label: c.label, ...(c.launchMonth ? { launchMonth: c.launchMonth } : {}), offerType: type, excerpt: c.excerpt });
  return {
    items: [item({ label: SELF_LABEL, launchMonth: month, excerpt: leadCloseExcerpt(self.cleanCopy) }), ...others.map(item)],
    others: others.length,
  };
}

/** Where the judge put this promo (0 = best), averaged over the runs that answered. Null when none did. */
export function h2hPosition(rankings: readonly (readonly string[])[], label = SELF_LABEL): { position: number; groupSize: number } | null {
  const positions = rankings.map((r) => ({ at: r.indexOf(label), size: r.length })).filter((r) => r.at >= 0);
  if (!positions.length) return null;
  return { position: positions.reduce((s, r) => s + r.at, 0) / positions.length, groupSize: positions[0]!.size };
}
