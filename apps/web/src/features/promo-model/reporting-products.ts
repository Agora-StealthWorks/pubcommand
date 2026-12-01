/**
 * Reporting products: what Reporting's sales rows (sales_records) say about publishers and publications, read as
 * EVIDENCE for the Publications registry, never as records (docs/DATA-MODEL.md "Reporting products"). Pure: no
 * database here (reporting-products-db.ts loads the rows).
 *
 * A sales row carries `affiliate` (the publisher, "Oxford Financial Group", or "AF: Paradigm Press" for an affiliate),
 * `item_code` (the product's pub code, "BRK"), `item_name` ("BRK - The Oxford Income Letter"), `creative_code` and
 * `pub_type` (FRONTEND / BACKEND…). A Reporting product is one distinct (affiliate, item code, item name) with its
 * sales-row counts.
 *
 * - Affiliate → registry publisher: the name after removing an "AF:" prefix, matched exactly to a publisher's name,
 *   alias or linked organization name (registry-core resolvePublisher). Never an invented alias: an unmatched
 *   affiliate is listed for review with a suggestion (the publisher whose name shares the most words); staff add the
 *   alias in Publications.
 * - Product → registry publication, within that publisher only: the publication whose pub code is the item code, else
 *   the one whose name or alias is the item name without its "CODE - " prefix.
 */
import { normalizeName, normalizePubCode, resolvePublisher, type Candidate, type RegistryIndex, type RegistryPublication } from "./registry-core";
import type { PromoBucket } from "./view-types";

export type ReportingProduct = {
  affiliate: string;
  itemCode: string;
  itemName: string;
  /** Sales rows of this product. */
  rows: number;
  /** Rows whose pub_type says front-end / back-end. */
  frontRows: number;
  backRows: number;
};

export type ProductStatus = "matched" | "no_publisher" | "ambiguous_publisher" | "no_publication" | "ambiguous_publication";

export type MappedProduct = ReportingProduct & {
  /** The affiliate without its "AF:" prefix. */
  affiliateName: string;
  /** The affiliate started with "AF:" (an affiliate selling the product). */
  isAffiliate: boolean;
  /** The item code as a pub code ("brk " → "BRK"). */
  code: string;
  /** The item name without its "CODE - " prefix. */
  name: string;
  publisherId: string | null;
  /** Several publishers carry the affiliate's name. */
  publisherCandidates: Candidate[];
  /** Unmatched affiliate: the publisher whose name shares the most words (a hint for staff, never applied). */
  suggestion: { id: string; name: string } | null;
  /** The publisher's publications with the item code as their pub code. */
  byCode: string[];
  /** The publisher's publications whose name or alias is the item name. */
  byName: string[];
  publicationId: string | null;
  status: ProductStatus;
};

const AF_PREFIX = /^\s*AF\s*:\s*/i;

/** "AF: Paradigm Press" → { name: "Paradigm Press", isAffiliate: true }. */
export function splitAffiliate(affiliate: string | null | undefined): { name: string; isAffiliate: boolean } {
  const raw = (affiliate ?? "").trim();
  return AF_PREFIX.test(raw) ? { name: raw.replace(AF_PREFIX, "").trim(), isAffiliate: true } : { name: raw, isAffiliate: false };
}

/** "BRK - The Oxford Income Letter" → "The Oxford Income Letter" (a leading pub code and a dash, colon or slash). */
export function itemNameWithoutCode(itemName: string | null | undefined, itemCode?: string | null): string {
  const raw = (itemName ?? "").trim();
  const code = normalizePubCode(itemCode);
  // "CODE - Name": the item's own code, or an upper-case code-looking word, then a spaced dash (or a colon).
  const spaced = /^([A-Za-z0-9]{1,12})(?:\s+[-–—/|]\s+|\s*:\s+)(.+)$/.exec(raw);
  if (spaced && ((code && normalizePubCode(spaced[1]) === code) || /^[A-Z0-9]{2,12}$/.test(spaced[1]!))) return spaced[2]!.trim();
  // "BRK-Name": only the item's own code ("AI-Powered Profits" keeps its name).
  const tight = code ? /^([A-Za-z0-9]{1,12})\s*[-–—:]\s*(.+)$/.exec(raw) : null;
  if (tight && normalizePubCode(tight[1]) === code) return tight[2]!.trim();
  return raw;
}

/** The front-end / back-end a pub_type names ("FRONTEND", "Front-End" → front_end), else null ("Product"). */
export function bucketOfPubType(pubType: string | null | undefined): PromoBucket | null {
  const t = (pubType ?? "").toLowerCase().replace(/[^a-z]/g, "");
  if (t === "frontend" || t === "fe") return "front_end";
  if (t === "backend" || t === "be") return "back_end";
  return null;
}

/** The funnel most rows say, when strictly more than half of the rows that say one do. */
export function majorityFunnel(frontRows: number, backRows: number): PromoBucket | null {
  const total = frontRows + backRows;
  if (!total) return null;
  if (frontRows * 2 > total) return "front_end";
  if (backRows * 2 > total) return "back_end";
  return null;
}

/** Words that say nothing about which publisher a name is. */
const FILLER = new Set(["and", "of", "inc", "llc", "ltd", "co", "company", "corp", "the", "a", "af"]);
const words = (value: string) => new Set(normalizeName(value).split(" ").filter((w) => w && !FILLER.has(w)));

/** The publisher whose name (or alias, or organization name) shares the most words with the text, when any share half. */
export function suggestPublisher(index: RegistryIndex, text: string): { id: string; name: string } | null {
  const want = words(text);
  if (!want.size) return null;
  let best: { id: string; name: string; score: number } | null = null;
  for (const p of index.publishers) {
    if (p.type === "GROUP") continue;
    for (const n of [p.name, ...(p.aliases ?? []), p.organizationName ?? ""]) {
      const have = words(n);
      if (!have.size) continue;
      const shared = [...want].filter((w) => have.has(w)).length;
      const score = shared / new Set([...want, ...have]).size;
      if (shared && score >= 0.5 - 1e-9 && (!best || score > best.score)) best = { id: p.id, name: p.name, score };
    }
  }
  return best ? { id: best.id, name: best.name } : null;
}

const nameKeys = (p: RegistryPublication) => [p.name, ...p.aliases].map(normalizeName);

/** One product against the registry (see the file comment). */
export function mapProduct(index: RegistryIndex, product: ReportingProduct): MappedProduct {
  const { name: affiliateName, isAffiliate } = splitAffiliate(product.affiliate);
  const code = normalizePubCode(product.itemCode);
  const name = itemNameWithoutCode(product.itemName, product.itemCode);
  const base = { ...product, affiliateName, isAffiliate, code, name, publisherCandidates: [] as Candidate[], suggestion: null, byCode: [] as string[], byName: [] as string[], publicationId: null };
  const publisher = resolvePublisher(index, affiliateName);
  if (publisher.status === "ambiguous") return { ...base, publisherId: null, publisherCandidates: publisher.candidates, status: "ambiguous_publisher" };
  if (!publisher.id) return { ...base, publisherId: null, suggestion: affiliateName ? suggestPublisher(index, affiliateName) : null, status: "no_publisher" };
  const own = index.publications.filter((p) => p.publisherId === publisher.id);
  const byCode = code ? own.filter((p) => p.code === code).map((p) => p.id) : [];
  const key = normalizeName(name);
  const named = key ? own.filter((p) => nameKeys(p).includes(key)) : [];
  // A publication's own name beats another's alias.
  const ownName = named.filter((p) => normalizeName(p.name) === key);
  const byName = (ownName.length ? ownName : named).map((p) => p.id);
  const out = { ...base, publisherId: publisher.id, byCode, byName };
  if (byCode.length === 1) return { ...out, publicationId: byCode[0]!, status: "matched" };
  if (byCode.length > 1) return { ...out, status: "ambiguous_publication" };
  if (byName.length === 1) return { ...out, publicationId: byName[0]!, status: "matched" };
  return { ...out, status: byName.length > 1 ? "ambiguous_publication" : "no_publication" };
}

export function mapProducts(index: RegistryIndex, products: readonly ReportingProduct[]): MappedProduct[] {
  return products.map((p) => mapProduct(index, p));
}

/** Sales rows grouped by (affiliate, item code, item name, pub type), as the database returns them. */
export type ProductGroupRow = { affiliate: string; itemCode: string; itemName: string; pubType: string; rows: number };

/** Group rows into products: one per distinct (affiliate, item code, item name), the pub types counted. */
export function productsFromRows(rows: readonly ProductGroupRow[]): ReportingProduct[] {
  const by = new Map<string, ReportingProduct>();
  for (const r of rows) {
    const affiliate = r.affiliate.trim();
    const itemCode = r.itemCode.trim();
    const itemName = r.itemName.trim();
    if (!affiliate && !itemCode && !itemName) continue;
    const k = JSON.stringify([affiliate, itemCode, itemName]);
    const p = by.get(k) ?? { affiliate, itemCode, itemName, rows: 0, frontRows: 0, backRows: 0 };
    const n = Number(r.rows) || 0;
    p.rows += n;
    const bucket = bucketOfPubType(r.pubType);
    if (bucket === "front_end") p.frontRows += n;
    if (bucket === "back_end") p.backRows += n;
    by.set(k, p);
  }
  return [...by.values()].sort((a, b) => b.rows - a.rows || a.affiliate.localeCompare(b.affiliate) || a.itemCode.localeCompare(b.itemCode) || a.itemName.localeCompare(b.itemName));
}

// ---------------------------------------------------------------------------------------------------------
// Creative codes: where a code's sales say it belongs.

/** One creative code's sales rows grouped by (affiliate, item code, item name). */
export type CodeSalesRow = { codeKey: string; affiliate: string; itemCode: string; itemName: string; rows: number };

/** A creative code's main product: the most common (affiliate, item code) of its sales rows, with its most common item name. */
export type CodeProduct = { codeKey: string; affiliate: string; itemCode: string; itemName: string; rows: number; totalRows: number };

/**
 * Per creative code, the (affiliate, item code) most of its sales rows have. A tie at the top decides nothing (the code
 * falls back to the pub-code prefix rule).
 */
export function mainProductByCode(rows: readonly CodeSalesRow[]): Map<string, CodeProduct> {
  const pairs = new Map<string, Map<string, { affiliate: string; itemCode: string; rows: number; names: Map<string, number> }>>();
  for (const r of rows) {
    if (!r.codeKey) continue;
    const affiliate = r.affiliate.trim();
    const itemCode = normalizePubCode(r.itemCode);
    const k = `${normalizeName(affiliate)}\u0000${itemCode}`;
    const byPair = pairs.get(r.codeKey) ?? new Map();
    const pair = byPair.get(k) ?? { affiliate, itemCode, rows: 0, names: new Map<string, number>() };
    const n = Number(r.rows) || 0;
    pair.rows += n;
    pair.names.set(r.itemName.trim(), (pair.names.get(r.itemName.trim()) ?? 0) + n);
    byPair.set(k, pair);
    pairs.set(r.codeKey, byPair);
  }
  const out = new Map<string, CodeProduct>();
  for (const [codeKey, byPair] of pairs) {
    const ranked = [...byPair.values()].sort((a, b) => b.rows - a.rows);
    const [top, second] = ranked;
    if (!top || (second && second.rows === top.rows)) continue;
    const itemName = [...top.names.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? "";
    out.set(codeKey, { codeKey, affiliate: top.affiliate, itemCode: top.itemCode, itemName, rows: top.rows, totalRows: ranked.reduce((n, p) => n + p.rows, 0) });
  }
  return out;
}
