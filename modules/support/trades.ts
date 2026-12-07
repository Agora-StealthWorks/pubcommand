/**
 * Track-record answers for finance brands. Read live from the official publication records
 * (Track Record → Overview, synced from Airtable or the publication's sheet), never copied in.
 * The result is the record's own return, so the agent says the same number the record shows.
 * Rules: closed trades only; only the brand's active, tracked publications. The rest are the
 * brand's settings (Support → Agents → Track record lookups, `TradeRules`): how many days an
 * unfiltered "recent" lookup covers (0 = a ticker, publication or dates is required), how many
 * trades one answer may list, and whether best/worst lists are allowed (off by default: results
 * are then ordered by close date, never by gain).
 */

export type TradeRow = {
  symbol: string;
  /** Options: the stock the option is on (a ticker question matches it too). */
  underlying?: string;
  name: string;
  direction: string;
  status: string;
  entryDate: Date;
  entryPrice: number | null;
  exitDate: Date | null;
  exitPrice: number | null;
  portfolio: string;
  publication: string;
  /** The publication's pub code (matched exactly by the publication filter). */
  publicationCode?: string;
  /** The record's own return as a fraction (0.25 = +25%). Used when present. */
  returnPct?: number | null;
};

export type TradeQuery = { ticker?: string; publication?: string; from?: string; to?: string; q?: string; order?: string };

/** Track-record lookup settings for one brand (support_settings.trades_*). */
export type TradeRules = {
  /** An unfiltered lookup returns trades closed in this many days. 0: a filter is required. */
  recentDays: number;
  /** Most trades one answer lists. */
  maxResults: number;
  /** Best/worst lists ("biggest winners", "worst trades") are allowed. */
  allowRanking: boolean;
};

export const DEFAULT_TRADE_RULES: TradeRules = { recentDays: 90, maxResults: 10, allowRanking: false };
export const TRADE_RULE_LIMITS = { recentDays: { min: 0, max: 3650 }, maxResults: { min: 1, max: 50 } } as const;

/** Stored or typed settings, clamped to the limits (bad values fall back to the defaults). */
export function tradeRules(input: Partial<Record<keyof TradeRules, unknown>> | null | undefined): TradeRules {
  const int = (value: unknown, fallback: number, { min, max }: { min: number; max: number }) => {
    const n = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
    return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
  };
  return {
    recentDays: int(input?.recentDays, DEFAULT_TRADE_RULES.recentDays, TRADE_RULE_LIMITS.recentDays),
    maxResults: int(input?.maxResults, DEFAULT_TRADE_RULES.maxResults, TRADE_RULE_LIMITS.maxResults),
    allowRanking: input?.allowRanking === true,
  };
}


const RANKING = /\b(worst|best|biggest|largest|top|bottom|losers?|losing|winners?|winning|most\s+(money|lost)|rank(ed|ing)?)\b/i;

export type TradeOrder = "recent" | "best" | "worst";
export type TradeFilters = { ticker: string | null; publication: string | null; from: Date | null; to: Date | null; order: TradeOrder; limit: number };
export type TradeCheck = { ok: true; filters: TradeFilters } | { ok: false; message: string };

const WORST = /\b(worst|bottom|losers?|losing|loss(es)?|down|most\s+(money\s+)?lost)\b/i;

function day(value: string | undefined): Date | null | "bad" {
  if (!value?.trim()) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value.trim())) return "bad";
  const d = new Date(`${value.trim()}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? "bad" : d;
}

export function checkTradeQuery(query: TradeQuery, now: Date = new Date(), rules: TradeRules = DEFAULT_TRADE_RULES): TradeCheck {
  const text = [query.q, query.ticker, query.publication].filter(Boolean).join(" ");
  const asked = query.order?.trim().toLowerCase();
  const explicit = asked === "best" || asked === "worst" || asked === "recent" ? asked : null;
  if (!rules.allowRanking) {
    // Ranking off: any ranking request, in the order or in any words, is refused (as it always was).
    if (explicit === "best" || explicit === "worst" || RANKING.test(text)) return { ok: false, message: "The track record can be looked up by ticker, publication or date, not ranked. Ask about a specific trade." };
  }
  // Ranking on: an explicit order wins; otherwise only the question text (never a ticker or a publication name such as
  // "Top Stock Picks") can ask for a ranked list.
  const order: TradeOrder = !rules.allowRanking
    ? "recent"
    : explicit ?? (query.q && RANKING.test(query.q) ? (WORST.test(query.q) ? "worst" : "best") : "recent");
  const ticker = query.ticker?.trim().toUpperCase().replace(/[^A-Z0-9.:-]/g, "").slice(0, 20) || null;
  const publication = query.publication?.trim().slice(0, 120) || null;
  const from = day(query.from);
  const to = day(query.to);
  if (from === "bad" || to === "bad") return { ok: false, message: "Dates must be YYYY-MM-DD." };
  const limit = rules.maxResults;
  if (!ticker && !publication && !from && !to) {
    if (!rules.recentDays) return { ok: false, message: "Give a ticker, a publication or a date range to look up." };
    const recent = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - rules.recentDays * 86_400_000);
    return { ok: true, filters: { ticker, publication, from: recent, to: null, order, limit } };
  }
  return { ok: true, filters: { ticker, publication, from, to, order, limit } };
}

export function closedResultPct(row: Pick<TradeRow, "direction" | "entryPrice" | "exitPrice" | "returnPct">): number | null {
  if (row.returnPct != null && Number.isFinite(row.returnPct)) return row.returnPct * 100;
  if (row.exitPrice == null || row.entryPrice == null || !(row.entryPrice > 0)) return null;
  const raw = ((row.exitPrice - row.entryPrice) / row.entryPrice) * 100;
  return row.direction === "SHORT" ? -raw : raw;
}

const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/** Closed rows only, filtered, capped. Newest close first, or by result only when the brand allows best/worst lists. */
export function selectTrades(rows: readonly TradeRow[], filters: TradeFilters): TradeRow[] {
  const byResult = (a: TradeRow, b: TradeRow) => {
    const x = closedResultPct(a) ?? (filters.order === "best" ? -Infinity : Infinity);
    const y = closedResultPct(b) ?? (filters.order === "best" ? -Infinity : Infinity);
    return filters.order === "best" ? y - x : x - y;
  };
  const pub = filters.publication?.toLowerCase();
  return rows
    .filter((r) => r.status === "CLOSED" && r.exitDate && (r.exitPrice != null || r.returnPct != null))
    .filter((r) => !filters.ticker || r.symbol.toUpperCase() === filters.ticker || r.underlying?.toUpperCase() === filters.ticker)
    .filter((r) => !pub || r.publicationCode?.toLowerCase() === pub || r.publication.toLowerCase().includes(pub) || r.portfolio.toLowerCase().includes(pub))
    .filter((r) => !filters.from || (r.exitDate as Date) >= filters.from)
    .filter((r) => !filters.to || (r.exitDate as Date) <= filters.to)
    .filter((r) => filters.order === "recent" || closedResultPct(r) != null)
    .sort((a, b) => (filters.order === "recent" ? 0 : byResult(a, b)) || (b.exitDate as Date).getTime() - (a.exitDate as Date).getTime() || a.symbol.localeCompare(b.symbol))
    .slice(0, filters.limit);
}

export function tradeAnswer(rows: readonly TradeRow[]) {
  return rows.map((r) => {
    const pct = closedResultPct(r);
    return {
      ticker: r.symbol,
      name: r.name || null,
      direction: r.direction === "SHORT" ? "short" : "long",
      publication: r.publication || r.portfolio,
      opened: iso(r.entryDate),
      closed: iso(r.exitDate),
      result: pct == null ? null : `${pct >= 0 ? "+" : ""}${pct.toFixed(1)}%`,
    };
  });
}
