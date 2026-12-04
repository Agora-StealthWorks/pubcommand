/**
 * The Promo Directory (the Promo Analyzer's landing page): pure parts — the real-results tier, the mail-date fallback,
 * query-param parsing, and filtering, sorting and paging of rows. No database here (directory.ts reads the rows).
 * Never carries money (revenue, orders, price): the directory shows the tier and the prediction band only.
 */
import type { PromoBand, PromoBucket } from "./view-types";

/**
 * As a page scope: ours: an organization's directory, its own promos (every brand it may see) AND every promo other
 * organizations share with all organizations (visibility.ts, sharing.ts) in one list; market: the market library
 * (external promos); all: the console's complete collection (every live promo of every organization and brand, the
 * market library included). As a row's scope: ours (the viewer's own), shared (another organization's, opened
 * read-only at /promo-studio/shared/<id>), market. "shared" is no longer a page scope: `?scope=shared` opens the one
 * list with the Organization filter "others".
 */
export type DirectoryScope = "ours" | "market" | "shared" | "all";

/** Copy filter: promos that have copy to read (a version or source text), or those still missing it. */
export type DirectoryCopy = "has" | "missing";

/** The real-results tier from the same-list pull rank (0–1]. */
export type DirectoryTier = "top10" | "upper" | "middle" | "lower" | "bottom10";

export const DIRECTORY_TIERS: readonly DirectoryTier[] = ["top10", "upper", "middle", "lower", "bottom10"];

export const DIRECTORY_TIER_LABELS: Record<DirectoryTier, string> = {
  top10: "Top 10%",
  upper: "Upper",
  middle: "Middle",
  lower: "Lower",
  bottom10: "Bottom 10%",
};

/** Badge tone of each tier. */
export const DIRECTORY_TIER_TONE: Record<DirectoryTier, "ok" | "accent" | "neutral" | "warn" | "danger"> = {
  top10: "ok",
  upper: "accent",
  middle: "neutral",
  lower: "warn",
  bottom10: "danger",
};

/** Higher is better: used to sort by tier. */
const TIER_ORDER: Record<DirectoryTier, number> = { top10: 5, upper: 4, middle: 3, lower: 2, bottom10: 1 };

/**
 * The tier of a pull rank: Top 10% at 0.9 and up, Upper 0.65–0.9, Middle 0.35–0.65, Lower 0.1–0.35, Bottom 10% under
 * 0.1. Null when there is no result yet (or the rank is not a number).
 */
export function tierOfRank(rank: number | null | undefined): DirectoryTier | null {
  if (typeof rank !== "number" || !Number.isFinite(rank)) return null;
  if (rank >= 0.9) return "top10";
  if (rank >= 0.65) return "upper";
  if (rank >= 0.35) return "middle";
  if (rank >= 0.1) return "lower";
  return "bottom10";
}

/** The date shown in the Mail date column, and where it came from. */
export type DirectoryMailDate = {
  /** "YYYY-MM" for a mail month, "YYYY-MM-DD" for an approximate run start date. */
  value: string;
  /**
   * reporting: Reporting's earliest mail date across the promo's creative codes ("Mail date"); promo: the planned mail
   * month a person set ("Planned mail date"); testbed: the testbed mail-month list and run_start: the old approximate
   * run start date (both "Approx. mail date (no Reporting data)", shown greyed).
   */
  source: "promo" | "reporting" | "testbed" | "run_start";
  /** Reporting only: the later months the promo was mailed again (YYYY-MM, ascending). */
  later?: string[];
};

const ymd = (d: Date | null | undefined) => (d && !Number.isNaN(d.getTime()) ? d.toISOString().slice(0, 10) : null);

/**
 * The mail date, in this order: Reporting's mail dates for the promo's creative codes (the earliest, with the later
 * re-mailings), the promo's planned mail month, the testbed's mail month for the code, and only then the old run
 * start date. Null when none.
 */
export function mailDateOf(input: {
  /** Reporting's distinct mail months (YYYY-MM or YYYY-MM-DD) across the promo's codes. */
  reportingMonths?: readonly string[] | null;
  /** Reporting's earliest mail date (when reportingMonths is not given). */
  reportingMonth?: Date | null;
  promoMonth?: Date | null;
  testbedMonth?: string | null;
  runStartDate?: Date | null;
}): DirectoryMailDate | null {
  const months = [...new Set((input.reportingMonths ?? []).map((m) => m.slice(0, 7)).filter((m) => /^\d{4}-\d{2}$/.test(m)))].sort();
  if (months.length) return { value: months[0]!, source: "reporting", ...(months.length > 1 ? { later: months.slice(1) } : {}) };
  const reporting = ymd(input.reportingMonth);
  if (reporting) return { value: reporting.slice(0, 7), source: "reporting" };
  const promo = ymd(input.promoMonth);
  if (promo) return { value: promo.slice(0, 7), source: "promo" };
  const testbed = /^\d{4}-\d{2}/.exec(input.testbedMonth?.trim() ?? "")?.[0];
  if (testbed) return { value: testbed, source: "testbed" };
  const run = ymd(input.runStartDate);
  if (run) return { value: run, source: "run_start" };
  return null;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2025-03" → "Mar 2025"; "2025-03-14" → "14 Mar 2025". */
export function formatMailDate(value: string): string {
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(value);
  if (!m) return value;
  const month = MONTHS[Number(m[2]) - 1] ?? m[2];
  return m[3] ? `${Number(m[3])} ${month} ${m[1]}` : `${month} ${m[1]}`;
}

/** The label of a mail date by where it came from. */
export function mailDateLabel(date: Pick<DirectoryMailDate, "source">): string {
  if (date.source === "reporting") return "Mail date";
  if (date.source === "promo") return "Planned mail date";
  return "Approx. mail date (no Reporting data)";
}

/**
 * The mail date for AI agents' JSON: `mail_date` (YYYY-MM), where it came from (`reporting`, `planned` or `approx`),
 * and the later months it was mailed again.
 */
export function mailDateJson(date: DirectoryMailDate | null | undefined): { mail_date: string | null; mail_date_source: "reporting" | "planned" | "approx" | null; mailed_again: string[] } {
  if (!date) return { mail_date: null, mail_date_source: null, mailed_again: [] };
  return { mail_date: date.value.slice(0, 7), mail_date_source: date.source === "reporting" ? "reporting" : date.source === "promo" ? "planned" : "approx", mailed_again: date.later ?? [] };
}

/** "Mailed again: Sep 2025, Jan 2026", or null. */
export function mailedAgainText(date: Pick<DirectoryMailDate, "later"> | null | undefined): string | null {
  return date?.later?.length ? `Mailed again: ${date.later.map(formatMailDate).join(", ")}` : null;
}

/** One row of the directory: one promo profile. No money fields. */
export type DirectoryRow = {
  id: string;
  /** No tier yet but sales in Reporting: the day the tier is due (first sale + 30 days), ISO. */
  tierDue?: string | null;
  /** The viewer's own promo that no other organization can see (organization view only; the console sees every promo). */
  orgOnly?: boolean;
  scope: DirectoryScope;
  title: string;
  gurus: string[];
  publisher: string | null;
  /** The publication (pub code, e.g. "TPU"). */
  publication: string | null;
  creativeCode: string | null;
  bucket: PromoBucket | null;
  /** promoType, shown when there is no bucket. */
  promoType: string | null;
  mailDate: DirectoryMailDate | null;
  tier: DirectoryTier | null;
  /** percentile: 0..1 within the bucket (filled by enrichRows; optional for older callers). */
  prediction: { band: PromoBand; backtest: boolean; percentile?: number } | null;
  /** The same-list result behind the tier: pull rank (0–1], lists, the last sale day counted (YYYY-MM-DD). No money. */
  pull?: DirectoryPull | null;
  createdAt: string;
  /** Publications registry links (ids). When set, publisher / publication / gurus above are the registry's names. */
  publisherId?: string | null;
  publicationId?: string | null;
  guruIds?: string[];
  /** Which of publisher / publication / gurus still show legacy promo text (shown greyed). */
  legacy?: { publisher: boolean; publication: boolean; gurus: boolean };
  /** Who decided the bucket (registry-core BucketSource). */
  typeSource?: string | null;
  /**
   * The linked publication's type, read from the registry at read time (never stored on the promo). `ungraded`: its own
   * group (Pro) or not graded, so the promo has no bucket and no grade; `reason` says why (the Tier cell's tooltip).
   */
  publicationType?: { key: string; label: string; ungraded: boolean; reason?: string | null } | null;
  /** The owner organization and brand (console rows, the viewer's own rows and other organizations' shared rows). */
  organizationId?: string | null;
  organizationName?: string | null;
  brandId?: string | null;
  brandName?: string | null;
  /** The promo has copy to read: a version or source text. False: "Copy needed". */
  hasCopy?: boolean;
  /** No registry publisher or no guru yet (own and console rows only). */
  missingLinks?: boolean;
  /** Who sees the promo (the console only: the Visibility dropdown). */
  visibility?: { value: "organization" | "all" | "platform"; source: "default" | "staff" | "draft"; defaultValue: "organization" | "all" | "platform" };
};

export type DirectoryPull = { rank: number; bucket: PromoBucket; lists: number; measured: string };

/**
 * A promo's type as people see it: its publication's type (publication_types, e.g. "Back-end", "Pro"), else its
 * Promo Model bucket ("Front-end" / "Back-end"), else null. Never the analyzer's offer format ("Mega-Bundle VSL"):
 * that is a secondary "Format" detail on the promo record.
 */
export function promoTypeLabel(row: Pick<DirectoryRow, "publicationType" | "bucket">): string | null {
  if (row.publicationType?.label) return row.publicationType.label;
  if (row.bucket === "front_end") return "Front-end";
  if (row.bucket === "back_end") return "Back-end";
  return null;
}

/** The Tier cell of a promo with no Reporting result yet: "Pending" (a Pro / ungraded type shows "Not graded"). */
export const TIER_PENDING = { label: "Pending", title: "Tier comes from the first 30 days of sales in Reporting" } as const;

/** The Pending tooltip: the day the tier is assigned when known (first sale + 30 days), else the general rule. */
export function tierPendingTitle(due: string | null | undefined): string {
  if (!due) return TIER_PENDING.title;
  const day = new Date(`${due}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
  return `Tier will be assigned on ${day}`;
}

/** The secondary line under a promo's title in the directory: "Brand: <brand>" (null when the brand is unknown). */
export const brandLine = (row: Pick<DirectoryRow, "brandName">): string | null => (row.brandName?.trim() ? `Brand: ${row.brandName.trim()}` : null);

export type DirectorySort = "mail_desc" | "mail_asc" | "title" | "tier";
export const DIRECTORY_SORTS: readonly DirectorySort[] = ["mail_desc", "mail_asc", "title", "tier"];

export type DirectoryFilters = {
  q: string;
  publisher: string;
  publication: string;
  /** Publications registry filters (ids): publisher, publication, guru. */
  publisherId: string;
  publicationId: string;
  guruId: string;
  /** A publication type key: front_end / back_end filter by the promo's Promo Model bucket; any other key (pro) by its publication's type. */
  type: string;
  /** A tier, "none" (no result yet), or "". */
  tier: DirectoryTier | "none" | "";
  /** A band, "none" (not predicted), or "". */
  band: PromoBand | "none" | "";
  /** Mail date range, "YYYY-MM" (inclusive), or "". Rows with no mail date are left out when either is set. */
  from: string;
  to: string;
  /** Owner organization: "ours", "others" (other organizations' shared promos), an organization id, or "". Brand: an id or "". */
  org: string;
  brand: string;
  copy: DirectoryCopy | "";
  /** "missing": promos with no registry publisher or no guru (the console's "Missing publisher or guru"). */
  links: "missing" | "";
};

export type DirectoryQuery = { scope: DirectoryScope; filters: DirectoryFilters; sort: DirectorySort; page: number };

export const DIRECTORY_PAGE_SIZE = 50;

type Params = URLSearchParams | Record<string, string | string[] | undefined>;

function read(params: Params, key: string): string {
  if (params instanceof URLSearchParams) return params.get(key)?.trim() ?? "";
  const v = params[key];
  return (Array.isArray(v) ? v[0] : v)?.trim() ?? "";
}

/** "YYYY-MM" (or a "YYYY-MM-DD" date) → "YYYY-MM"; anything else → "". */
function monthParam(value: string): string {
  const m = /^(\d{4})-(0[1-9]|1[0-2])(?:-\d{2})?$/.exec(value);
  return m ? `${m[1]}-${m[2]}` : "";
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuidParam = (value: string) => (UUID.test(value) ? value.toLowerCase() : "");
/** The Organization filter: "ours", "others" (other organizations' shared promos) or an organization id. */
const orgParam = (value: string) => (value === "ours" || value === "others" ? value : uuidParam(value));

/** The page's query params → a valid query; anything unknown falls back to the default. */
export function parseDirectoryParams(params: Params): DirectoryQuery {
  const asked = read(params, "scope");
  // "shared" was a separate tab; it is now the Organization filter preset "others" on the one list.
  const scope: DirectoryScope = asked === "market" || asked === "all" ? asked : "ours";
  const copy = read(params, "copy");
  const type = read(params, "type");
  const tier = read(params, "tier");
  const band = read(params, "band");
  const sort = read(params, "sort");
  const page = Number.parseInt(read(params, "page"), 10);
  return {
    scope,
    filters: {
      q: read(params, "q").slice(0, 200),
      publisher: read(params, "publisher").slice(0, 200),
      publication: read(params, "pub").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 20),
      publisherId: uuidParam(read(params, "pid")),
      publicationId: uuidParam(read(params, "pubid")),
      guruId: uuidParam(read(params, "guru")),
      type: /^[a-z][a-z0-9_]{0,39}$/.test(type) ? type : "",
      tier: (DIRECTORY_TIERS as readonly string[]).includes(tier) || tier === "none" ? (tier as DirectoryTier | "none") : "",
      band: band === "low" || band === "middle" || band === "high" || band === "none" ? band : "",
      from: monthParam(read(params, "from")),
      to: monthParam(read(params, "to")),
      org: orgParam(read(params, "org")) || (asked === "shared" ? "others" : ""),
      brand: uuidParam(read(params, "brand")),
      copy: copy === "has" || copy === "missing" ? copy : "",
      links: read(params, "links") === "missing" ? "missing" : "",
    },
    sort: (DIRECTORY_SORTS as readonly string[]).includes(sort) ? (sort as DirectorySort) : "mail_desc",
    page: Number.isFinite(page) && page > 1 ? Math.min(page, 10_000) : 1,
  };
}

/** The query back as URL params (defaults left out), with overrides; used by every link on the page. */
export function directoryHref(query: DirectoryQuery, change: Partial<Omit<DirectoryQuery, "filters">> & { filters?: Partial<DirectoryFilters> } = {}): string {
  const next = { ...query, ...change, filters: { ...query.filters, ...change.filters } };
  // Changing anything but the page goes back to page 1.
  if (change.page === undefined) next.page = 1;
  const p = new URLSearchParams();
  if (next.scope !== "ours") p.set("scope", next.scope);
  if (next.filters.q) p.set("q", next.filters.q);
  if (next.filters.publisher) p.set("publisher", next.filters.publisher);
  if (next.filters.publication) p.set("pub", next.filters.publication);
  if (next.filters.publisherId) p.set("pid", next.filters.publisherId);
  if (next.filters.publicationId) p.set("pubid", next.filters.publicationId);
  if (next.filters.guruId) p.set("guru", next.filters.guruId);
  if (next.filters.type) p.set("type", next.filters.type);
  if (next.filters.tier) p.set("tier", next.filters.tier);
  if (next.filters.band) p.set("band", next.filters.band);
  if (next.filters.from) p.set("from", next.filters.from);
  if (next.filters.to) p.set("to", next.filters.to);
  if (next.filters.org) p.set("org", next.filters.org);
  if (next.filters.brand) p.set("brand", next.filters.brand);
  if (next.filters.copy) p.set("copy", next.filters.copy);
  if (next.filters.links) p.set("links", next.filters.links);
  if (next.sort !== "mail_desc") p.set("sort", next.sort);
  if (next.page > 1) p.set("page", String(next.page));
  const qs = p.toString();
  return qs ? `/promo-studio?${qs}` : "/promo-studio";
}

const norm = (s: string | null | undefined) => (s ?? "").toLowerCase();

/** Rows that match the search (title, publisher, guru, publication, creative code) and the filters. */
export function filterRows(rows: readonly DirectoryRow[], f: DirectoryFilters): DirectoryRow[] {
  const q = norm(f.q);
  const qCode = f.q.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return rows.filter((r) => {
    if (q) {
      const text = [r.title, r.publisher, ...r.gurus, r.publication].some((v) => norm(v).includes(q));
      const code = qCode !== "" && (r.creativeCode ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").includes(qCode);
      if (!text && !code) return false;
    }
    if (f.publisher && norm(r.publisher) !== norm(f.publisher)) return false;
    if (f.publication && (r.publication ?? "").toUpperCase() !== f.publication) return false;
    if (f.publisherId && r.publisherId !== f.publisherId) return false;
    if (f.publicationId && r.publicationId !== f.publicationId) return false;
    if (f.guruId && !(r.guruIds ?? []).includes(f.guruId)) return false;
    if (f.type && (f.type === "front_end" || f.type === "back_end" ? r.bucket !== f.type : r.publicationType?.key !== f.type)) return false;
    if (f.tier && (f.tier === "none" ? r.tier !== null : r.tier !== f.tier)) return false;
    if (f.band && (f.band === "none" ? r.prediction !== null : r.prediction?.band !== f.band)) return false;
    if (f.org === "ours" ? r.scope !== "ours" : f.org === "others" ? r.scope !== "shared" : f.org && r.organizationId !== f.org) return false;
    if (f.brand && r.brandId !== f.brand) return false;
    if (f.copy && (f.copy === "has") !== Boolean(r.hasCopy)) return false;
    if (f.links === "missing" && !r.missingLinks) return false;
    if (f.from || f.to) {
      const month = r.mailDate?.value.slice(0, 7);
      if (!month || (f.from && month < f.from) || (f.to && month > f.to)) return false;
    }
    return true;
  });
}

/** Every filter cleared (search included). */
export const NO_FILTERS: DirectoryFilters = { q: "", publisher: "", publication: "", publisherId: "", publicationId: "", guruId: "", type: "", tier: "", band: "", from: "", to: "", org: "", brand: "", copy: "", links: "" };

/** Sort key of a mail date: run start dates count as their month. */
const mailKey = (r: DirectoryRow) => r.mailDate?.value.slice(0, 7) ?? null;

/** Sorted copy. Rows with no mail date or no tier go last; ties keep the newest upload first. */
export function sortRows(rows: readonly DirectoryRow[], sort: DirectorySort): DirectoryRow[] {
  const byNewest = (a: DirectoryRow, b: DirectoryRow) => b.createdAt.localeCompare(a.createdAt);
  return [...rows].sort((a, b) => {
    if (sort === "title") return a.title.localeCompare(b.title, "en", { sensitivity: "base" }) || byNewest(a, b);
    if (sort === "tier") {
      const ta = a.tier ? TIER_ORDER[a.tier] : 0;
      const tb = b.tier ? TIER_ORDER[b.tier] : 0;
      return tb - ta || byNewest(a, b);
    }
    const ma = mailKey(a);
    const mb = mailKey(b);
    if (ma !== mb) {
      if (!ma) return 1;
      if (!mb) return -1;
      return sort === "mail_asc" ? ma.localeCompare(mb) : mb.localeCompare(ma);
    }
    return byNewest(a, b);
  });
}

/** One page of rows (1-based), with the page actually shown (clamped to the last page). */
export function pageRows<T>(rows: readonly T[], page: number, size = DIRECTORY_PAGE_SIZE): { items: T[]; page: number; pages: number } {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const shown = Math.min(Math.max(page, 1), pages);
  return { items: rows.slice((shown - 1) * size, shown * size), page: shown, pages };
}

/** Distinct, sorted values for a filter's options. */
export function optionsOf(rows: readonly DirectoryRow[], pick: (r: DirectoryRow) => string | null): string[] {
  return [...new Set(rows.map(pick).filter((v): v is string => Boolean(v)))].sort((a, b) => a.localeCompare(b));
}

/**
 * When a promo with sales but no tier yet gets one: 30 days after its codes' first sale in Reporting (the tier needs
 * the first 30 days of sales). Null when the codes have no sale.
 */
export function tierDueOf(keys: readonly string[], firstSales: ReadonlyMap<string, string>): string | null {
  const firsts = keys.map((k) => firstSales.get(k)).filter((d): d is string => Boolean(d)).sort();
  if (!firsts.length) return null;
  const due = new Date(`${firsts[0]}T00:00:00Z`);
  due.setUTCDate(due.getUTCDate() + 30);
  return due.toISOString().slice(0, 10);
}
