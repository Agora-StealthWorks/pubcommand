/**
 * Publication records (console → Publications): the pure parts of the Publishers, Brands, Publications and Gurus
 * directories — row types, filter parsing and filtering. No database here (records.ts reads the rows).
 *
 * Every row is a view of one registry record (AGENTS.md "One record per real thing"): names, codes and aliases are
 * read from the registry, never copied.
 */

import { DEFAULT_PUBLICATION_TYPES, typeLabel, type PublicationType } from "../publication-types/core";

export type Ref = { id: string; name: string };
export type OrgRef = { id: string; name: string; slug: string };

/** Counts shown in the directories and on profiles. Emails and promos are capped reads (see records.ts). */
export type RecordCounts = { brands?: number; publications?: number; gurus?: number; emails: number; promos: number };

/** What every directory row carries for filtering. */
type Filterable = {
  id: string;
  name: string;
  aliases: string[];
  codes: string[];
  feed: string;
  /** Every feed it is in, when more than its feed (a group with several niches). */
  niches?: string[];
  /** The publisher types this row belongs to (its own type for a publisher, its publisher's for the rest). */
  types: string[];
  /** Publishers this row belongs to (its own id for a publisher). */
  publisherIds: string[];
  /** Linked to a PubCommand organization. */
  org: OrgRef | null;
};

export type PublisherRow = Filterable & { kind: "publisher"; type: string; /** Its niches: a group can have several (Agora: FINPUB, HEALTH). */ niches: string[]; parent: Ref | null; domains: string[]; counts: RecordCounts };
export type BrandRow = Filterable & { kind: "brand"; publisher: Ref; linkedBrand: Ref | null; counts: RecordCounts };
export type PublicationRow = Filterable & {
  kind: "publication";
  code: string | null;
  funnel: string | null;
  publisher: Ref;
  brand: Ref | null;
  /** The linked Publication Setup record's status (active, launching, paused, retired); null when not linked. */
  setupStatus: string | null;
  /** Its main editor: the registry guru (id and current name, read from ispy_gurus), or null when no guru is linked. */
  editor: Ref | null;
  counts: RecordCounts;
};

/**
 * A publication's main editor among its linked gurus (ispy_guru_publications): the guru its Publication Setup record
 * names as lead editor, else an editor-role guru (by name). Contributors never count as gurus (not even a lead linked
 * to the publication as contributor), so a publication with only contributors has none (null, shown as "—").
 */
export function mainEditorId(links: readonly { guruId: string; name: string; role: "editor" | "contributor" }[], leadGuruIds: readonly string[] = []): string | null {
  const editors = links.filter((l) => l.role === "editor");
  if (!editors.length) return null;
  const linked = new Set(editors.map((l) => l.guruId));
  const lead = leadGuruIds.find((id) => linked.has(id));
  if (lead) return lead;
  return [...editors].sort((a, b) => a.name.localeCompare(b.name) || a.guruId.localeCompare(b.guruId))[0]!.guruId;
}
export type GuruRow = Filterable & {
  kind: "guru";
  publisher: Ref | null;
  /** Its publications, with its role on each (editor or contributor). */
  publications: (Ref & { role: "editor" | "contributor" })[];
  /** Linked only as a contributor (support staff): hidden from the directory unless "Show contributors" is on. */
  contributorOnly: boolean;
  /** Who set the publisher: null, staff, auto or curated (auto / curated: "set by mapping: check"). */
  publisherSource: string | null;
  counts: RecordCounts;
};

/** The Gurus directory's extra filters: role, contributors shown, and the Needs mapping view. */
export type GuruFilters = { role: "" | "editor" | "contributor"; contributors: boolean; unmapped: boolean };

export function parseGuruFilters(params: Record<string, string | string[] | undefined>): GuruFilters {
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const role = one(params.role);
  return { role: role === "editor" || role === "contributor" ? role : "", contributors: one(params.contributors) === "1", unmapped: one(params.unmapped) === "1" };
}

/**
 * Gurus shown for these filters. Contributor-only gurus are left out unless "Show contributors" is on or the Role
 * filter asks for contributors. Role "editor": editor on at least one publication; "contributor": contributor on at
 * least one. `needsMapping` limits to those ids (the Needs mapping view; the same contributor rule applies).
 */
export function filterGurus<T extends GuruRow>(rows: readonly T[], f: GuruFilters, needsMapping?: ReadonlySet<string>): T[] {
  return rows.filter((g) => {
    if (needsMapping && !needsMapping.has(g.id)) return false;
    if (g.contributorOnly && !f.contributors && f.role !== "contributor") return false;
    if (f.role && !g.publications.some((p) => p.role === f.role)) return false;
    return true;
  });
}

export type RecordFilters = {
  /** Search: name, alias or code (case and punctuation ignored). */
  q: string;
  /** A feed (FINPUB, HEALTH) or "" for all feeds. */
  feed: string;
  /** A publisher id or "". */
  publisher: string;
  /** A publisher type (INTERNAL, COMPETITOR…) or "". */
  type: string;
  /** "yes": linked to a PubCommand organization; "no": not linked; "": either. */
  linked: "" | "yes" | "no";
};

export const NO_RECORD_FILTERS: RecordFilters = { q: "", feed: "", publisher: "", type: "", linked: "" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Params = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/** The directory filters from a page's query string. Unknown values are dropped; feed defaults to all feeds. */
export function parseRecordFilters(params: Params): RecordFilters {
  const feed = one(params.feed).toUpperCase();
  const type = one(params.type).toUpperCase();
  const linked = one(params.linked);
  const publisher = one(params.publisher);
  return {
    q: one(params.q).trim().slice(0, 200),
    feed: /^[A-Z]{2,20}$/.test(feed) ? feed : "",
    publisher: UUID.test(publisher) ? publisher : "",
    type: /^[A-Z_]{2,20}$/.test(type) ? type : "",
    linked: linked === "yes" || linked === "no" ? linked : "",
  };
}

/** A directory link with these filters (empty ones left out). */
export function recordsHref(base: string, filters: RecordFilters, change: Partial<RecordFilters> = {}): string {
  const next = { ...filters, ...change };
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(next)) if (v) qs.set(k, v);
  const s = qs.toString();
  return s ? `${base}?${s}` : base;
}

/** Lower case, "&" as "and", no leading "the", letters and digits only: how names, aliases and codes are compared. */
export function canonSearch(value: string): string {
  return value
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/^\s*the\s+/, "")
    .replace(/[^a-z0-9]+/g, "");
}

/** Rows matching the filters, sorted by name (case-insensitive). */
export function filterRecords<T extends Filterable>(rows: readonly T[], f: RecordFilters): T[] {
  const q = canonSearch(f.q);
  return rows
    .filter((r) => {
      if (f.feed && !(r.niches ?? [r.feed]).includes(f.feed)) return false;
      if (f.publisher && !r.publisherIds.includes(f.publisher)) return false;
      if (f.type && !r.types.includes(f.type)) return false;
      if (f.linked === "yes" && !r.org) return false;
      if (f.linked === "no" && r.org) return false;
      if (q && ![r.name, ...r.aliases, ...r.codes].some((s) => canonSearch(s).includes(q))) return false;
      return true;
    })
    .sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }) || a.id.localeCompare(b.id));
}

/** Add up counts per key from groupBy rows ({ key, n }); null keys are skipped. */
export function countMap(rows: readonly { key: string | null; n: number }[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of rows) if (r.key) out.set(r.key, (out.get(r.key) ?? 0) + r.n);
  return out;
}

/** The sum of a count map over these keys. */
export function sumOver(map: ReadonlyMap<string, number>, keys: Iterable<string>): number {
  let n = 0;
  for (const k of new Set(keys)) n += map.get(k) ?? 0;
  return n;
}

/** The publication type's name ("Front-end", "Back-end", "Pro"), "—" when none. `types`: the loaded list (publication-types store). */
export function funnelLabel(funnel: string | null | undefined, types: readonly PublicationType[] = DEFAULT_PUBLICATION_TYPES): string {
  return typeLabel(types, funnel);
}

/** The guru-email rule: names to match on ispy_emails.gurus (its name and aliases, trimmed, no blanks, no repeats). */
export function guruNames(guru: { name: string; aliases: string[] }): string[] {
  return [...new Set([guru.name, ...guru.aliases].map((s) => s.trim()).filter(Boolean))];
}

/**
 * Where a promo on a profile opens: the console's own promo page for the console workspace's promos, the market view
 * for market (non-internal) promos, otherwise the promo page in its organization's app.
 */
export function promoHref(
  promo: { id: string; organization: { slug: string } | null; ownership: string },
  consoleSlug: string,
  orgUrl: (slug: string, path: string) => string,
): string {
  if (promo.organization?.slug === consoleSlug) return `/promo-studio/${promo.id}`;
  if (!promo.organization || promo.ownership !== "internal") return `/promo-studio/market/${promo.id}`;
  return orgUrl(promo.organization.slug, `/promo-studio/${promo.id}`);
}

/** A Publication Setup status as people read it. */
export function setupStatusLabel(status: string | null): string {
  if (!status) return "Not in Publication Setup";
  if (status === "deleted") return "Setup record deleted";
  return status.charAt(0).toUpperCase() + status.slice(1);
}
