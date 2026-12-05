/**
 * Feed rules with no database: frequency, how long a feed runs, when it is due, who can see it,
 * and the small normalizers (URLs, sources, tickers, data type names). Tested in aggregator.test.ts.
 */
import { createHash } from "node:crypto";

export const FREQUENCIES = ["HOURLY", "EVERY_6H", "DAILY", "WEEKLY", "MANUAL"] as const;
export type Frequency = (typeof FREQUENCIES)[number];
export const FREQUENCY_LABEL: Record<Frequency, string> = {
  HOURLY: "Every hour",
  EVERY_6H: "Every 6 hours",
  DAILY: "Daily",
  WEEKLY: "Weekly",
  MANUAL: "Only when I run it",
};
const FREQUENCY_MS: Record<Frequency, number | null> = {
  HOURLY: 3_600_000,
  EVERY_6H: 6 * 3_600_000,
  DAILY: 24 * 3_600_000,
  WEEKLY: 7 * 24 * 3_600_000,
  MANUAL: null,
};

export const DURATIONS = ["1w", "2w", "1m", "3m", "date", "forever"] as const;
export type Duration = (typeof DURATIONS)[number];
export const DEFAULT_DURATION: Duration = "2w";
export const DURATION_LABEL: Record<Duration, string> = {
  "1w": "1 week",
  "2w": "2 weeks",
  "1m": "1 month",
  "3m": "3 months",
  date: "Until a date",
  forever: "Indefinitely",
};

export const ENGINES = ["PUBCOMMAND", "GROKBOT", "BOTH"] as const;
export type Engine = (typeof ENGINES)[number];
export const ENGINE_LABEL: Record<Engine, string> = { PUBCOMMAND: "PubCommand only", GROKBOT: "GrokBot only", BOTH: "PubCommand and GrokBot" };

export const DETECTED_VIA = ["web_search", "x", "source_revisit", "historical", "manual", "grokbot"] as const;
export type DetectedVia = (typeof DETECTED_VIA)[number];
export const DETECTED_LABEL: Record<DetectedVia, string> = {
  web_search: "Web search",
  x: "X scan",
  source_revisit: "Source revisit",
  historical: "Historical crawl",
  manual: "Manual",
  grokbot: "GrokBot",
};

export const HISTORY_WINDOWS = { "30d": 30, "90d": 90, "1y": 365 } as const;
export type HistoryWindow = keyof typeof HISTORY_WINDOWS;

const DAY = 86_400_000;

export function isFrequency(value: unknown): value is Frequency {
  return typeof value === "string" && (FREQUENCIES as readonly string[]).includes(value);
}
export function isEngine(value: unknown): value is Engine {
  return typeof value === "string" && (ENGINES as readonly string[]).includes(value);
}
export function isDuration(value: unknown): value is Duration {
  return typeof value === "string" && (DURATIONS as readonly string[]).includes(value);
}

/** When a feed with this duration ends. Null means it runs until someone stops it. A past or bad date falls back to 2 weeks. */
export function endsAtFor(duration: Duration, now: Date, until?: string | null): Date | null {
  switch (duration) {
    case "1w":
      return new Date(now.getTime() + 7 * DAY);
    case "2w":
      return new Date(now.getTime() + 14 * DAY);
    case "1m":
      return new Date(now.getTime() + 30 * DAY);
    case "3m":
      return new Date(now.getTime() + 91 * DAY);
    case "forever":
      return null;
    case "date": {
      const parsed = until && /^\d{4}-\d{2}-\d{2}$/.test(until) ? new Date(`${until}T23:59:00-05:00`) : null;
      return parsed && !Number.isNaN(parsed.getTime()) && parsed.getTime() > now.getTime() ? parsed : new Date(now.getTime() + 14 * DAY);
    }
  }
}

/** The next scheduled run after `from`, or null for a manual feed. */
export function nextRunAfter(frequency: Frequency, from: Date): Date | null {
  const step = FREQUENCY_MS[frequency];
  return step === null ? null : new Date(from.getTime() + step);
}

export type DueFeed = { status: string; frequency: string; nextRunAt: Date | null; endsAt: Date | null; engine: string; deletedAt?: Date | null };

/** A feed the collect job should run now: active, not ended, not manual, PubCommand collects, and its time has come. */
export function isDue(feed: DueFeed, now: Date): boolean {
  if (feed.deletedAt) return false;
  if (feed.status !== "ACTIVE" || feed.frequency === "MANUAL" || feed.engine === "GROKBOT") return false;
  if (feed.endsAt && feed.endsAt.getTime() <= now.getTime()) return false;
  return !feed.nextRunAt || feed.nextRunAt.getTime() <= now.getTime();
}

/** A feed past its end date that should be marked ENDED. */
export function hasEnded(feed: { status: string; endsAt: Date | null }, now: Date): boolean {
  return feed.status !== "ENDED" && Boolean(feed.endsAt) && feed.endsAt!.getTime() <= now.getTime();
}

// ---------------------------------------------------------------------------
// Access
// ---------------------------------------------------------------------------

export type FeedAccess = "none" | "view" | "edit" | "owner" | "admin";

/**
 * Feeds are private to their owner. Shared with the organization: everyone who can open the app may view.
 * Email shares give view or edit. Organization admins manage every feed. Without aggregator.write, any access is view.
 */
export function feedAccess(input: {
  ownerId: string;
  visibility: string;
  viewerId: string;
  viewerEmail: string;
  isAdmin: boolean;
  canWrite: boolean;
  shares: readonly { email: string; permission: string }[];
}): FeedAccess {
  const readOnly = (level: FeedAccess): FeedAccess => (input.canWrite ? level : "view");
  if (input.ownerId === input.viewerId) return readOnly("owner");
  if (input.isAdmin) return readOnly("admin");
  const email = input.viewerEmail.trim().toLowerCase();
  const share = input.shares.find((row) => row.email.trim().toLowerCase() === email);
  if (share) return share.permission === "edit" ? readOnly("edit") : "view";
  if (input.visibility === "ORG") return "view";
  return "none";
}
export const canViewFeed = (access: FeedAccess) => access !== "none";
export const canEditFeed = (access: FeedAccess) => access === "edit" || access === "owner" || access === "admin";
export const canManageFeed = (access: FeedAccess) => access === "owner" || access === "admin";

// ---------------------------------------------------------------------------
// URLs, sources, dedupe
// ---------------------------------------------------------------------------

const TRACKING = /^(utm_|fbclid$|gclid$|mc_cid$|mc_eid$|ref$|ref_src$|cmpid$|ocid$|sr_share$|igshid$|s$|t$)/i;

/** One spelling per article URL: https, no fragment, no tracking parameters, no trailing slash, lower-case host. */
export function normalizeArticleUrl(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  url.hash = "";
  url.hostname = url.hostname.toLowerCase().replace(/^(www\.|m\.|mobile\.)/, "");
  if (/(^|\.)twitter\.com$|(^|\.)x\.com$/.test(url.hostname)) {
    url.hostname = "x.com";
    url.search = "";
  }
  for (const key of [...url.searchParams.keys()]) if (TRACKING.test(key)) url.searchParams.delete(key);
  url.searchParams.sort();
  if (url.pathname.length > 1 && url.pathname.endsWith("/")) url.pathname = url.pathname.replace(/\/+$/, "");
  const text = url.toString();
  return text.replace(/^http:\/\//, "https://").slice(0, 2000);
}

/** The source library key for a URL: the site's domain, or the X handle for an X post. */
export function sourceKeyFor(raw: string): { kind: "site" | "x_account"; key: string } | null {
  const normalized = normalizeArticleUrl(raw);
  if (!normalized) return null;
  const url = new URL(normalized);
  if (url.hostname === "x.com") {
    const handle = url.pathname.split("/").filter(Boolean)[0];
    if (!handle || !/^[A-Za-z0-9_]{1,15}$/.test(handle) || ["i", "home", "search", "hashtag"].includes(handle.toLowerCase())) return null;
    return { kind: "x_account", key: handle.toLowerCase() };
  }
  return { kind: "site", key: url.hostname };
}

/** A source someone typed: a URL, a bare domain, or an @handle. */
export function parseSourceInput(raw: string): { kind: "site" | "x_account"; key: string } | null {
  const text = raw.trim();
  const handle = /^@([A-Za-z0-9_]{1,15})$/.exec(text) ?? /^(?:https?:\/\/)?(?:www\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})\/?$/i.exec(text);
  if (handle) return { kind: "x_account", key: handle[1]!.toLowerCase() };
  const asUrl = /^https?:\/\//i.test(text) ? text : `https://${text}`;
  const key = sourceKeyFor(asUrl);
  if (!key || (key.kind === "site" && !key.key.includes("."))) return null;
  return key;
}

export function sourceLabel(source: { kind: string; key: string }): string {
  return source.kind === "x_account" ? `@${source.key}` : source.key;
}

/** Hash of the article's words, so the same story at two addresses is caught. Null for very short text. */
export function contentHash(text: string): string | null {
  const words = text.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean);
  if (words.length < 60) return null;
  return createHash("sha256").update(words.slice(0, 400).join(" ")).digest("hex");
}

// ---------------------------------------------------------------------------
// Tickers and data types
// ---------------------------------------------------------------------------

const NOT_TICKERS = new Set(["A", "I", "AI", "CEO", "CFO", "USA", "US", "UK", "EU", "GDP", "CPI", "ETF", "IPO", "SEC", "FED", "THE", "AND", "FOR", "NEW", "Q1", "Q2", "Q3", "Q4", "YOY", "EPS", "LLC", "INC"]);

/** Upper-case, de-duplicated stock tickers. Keeps exchange forms like BRK.B and 7203.T; drops common words. */
export function normalizeTickers(values: readonly unknown[], max = 20): string[] {
  const out: string[] = [];
  for (const value of values) {
    if (typeof value !== "string") continue;
    const ticker = value.trim().replace(/^\$/, "").toUpperCase();
    if (!/^[A-Z0-9]{1,6}([.-][A-Z0-9]{1,3})?$/.test(ticker) || /^\d+$/.test(ticker) || NOT_TICKERS.has(ticker)) continue;
    if (!out.includes(ticker)) out.push(ticker);
    if (out.length >= max) break;
  }
  return out;
}

/** The comparable form of a data type name: lower case, no punctuation, singular-ish. */
export function typeKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => (word.length > 3 && word.endsWith("s") && !word.endsWith("ss") ? word.slice(0, -1) : word))
    .join(" ");
}

/** Tidy a data type name for display: trimmed, single spaces, first letter capital, at most 60 characters. */
export function cleanTypeName(name: string): string {
  const text = name.replace(/\s+/g, " ").trim().slice(0, 60);
  return text ? text[0]!.toUpperCase() + text.slice(1) : "";
}

export type TypeRow = { id: string; name: string; enabled: boolean; mergedIntoId: string | null };

/**
 * Match the AI's suggested type names to the feed's types. Enabled types match by key; a name that matches a
 * merged type goes to the type it was merged into; a name that matches a turned-off type is dropped (that type is
 * no longer used). Unmatched names are returned as new types (at most `maxNew`).
 */
export function matchTypes(suggested: readonly string[], types: readonly TypeRow[], maxNew = 2): { ids: string[]; create: string[] } {
  const byKey = new Map(types.map((row) => [typeKey(row.name), row]));
  const byId = new Map(types.map((row) => [row.id, row]));
  const ids: string[] = [];
  const create: string[] = [];
  for (const raw of suggested) {
    const name = cleanTypeName(raw);
    if (!name) continue;
    let row = byKey.get(typeKey(name));
    for (let hops = 0; row?.mergedIntoId && hops < 5; hops++) row = byId.get(row.mergedIntoId);
    if (row) {
      if (row.enabled && !ids.includes(row.id)) ids.push(row.id);
      continue;
    }
    if (create.length < maxNew && !create.some((item) => typeKey(item) === typeKey(name))) create.push(name);
  }
  return { ids, create };
}

/** Pairs of enabled types whose names are the same once normalized (the nightly tidy merges these without asking the AI). */
export function obviousMerges(types: readonly TypeRow[]): { from: string; into: string }[] {
  const seen = new Map<string, string>();
  const merges: { from: string; into: string }[] = [];
  for (const row of types) {
    if (!row.enabled || row.mergedIntoId) continue;
    const key = typeKey(row.name);
    const keep = seen.get(key);
    if (keep) merges.push({ from: row.id, into: keep });
    else seen.set(key, row.id);
  }
  return merges;
}

/** The Eastern calendar day (YYYY-MM-DD) and hour of a moment. */
export function easternDay(at: Date): { day: string; hour: number } {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hour12: false }).formatToParts(at);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return { day: `${get("year")}-${get("month")}-${get("day")}`, hour: Number(get("hour")) % 24 };
}
