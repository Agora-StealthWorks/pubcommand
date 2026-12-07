import { tenantDb } from "@pubcommand/db";
import { brandServices, trackedEntries } from "../trackrecord/record/data";
import { checkTradeQuery, selectTrades, tradeAnswer, tradeRules, type TradeQuery, type TradeRow, type TradeRules } from "../../../../../modules/support/trades";

/**
 * Track-record lookups for finance brands, read live from the official publication records
 * (Track Record → Overview: track_record_trades, synced from Airtable or the publication's sheet).
 * Active, tracked publications of the brand only; closed trades only; the record's own return.
 * Filtered in the database; the rules live in modules/support/trades.ts and the brand's settings (`brandTradeRules`).
 */
/** The brand's track-record lookup settings (Support → Agents), defaults when it has none. */
export async function brandTradeRules(organizationId: string, brandId: string): Promise<TradeRules> {
  const row = await tenantDb(organizationId).supportSettings.findFirst({ where: { brandId }, select: { tradesRecentDays: true, tradesMaxResults: true, tradesAllowRanking: true } });
  return tradeRules(row ? { recentDays: row.tradesRecentDays, maxResults: row.tradesMaxResults, allowRanking: row.tradesAllowRanking } : null);
}

export async function lookupTrades(organizationId: string, brandId: string, query: TradeQuery): Promise<{ ok: true; trades: ReturnType<typeof tradeAnswer> } | { ok: false; message: string }> {
  const check = checkTradeQuery(query, new Date(), await brandTradeRules(organizationId, brandId));
  if (!check.ok) return check;
  const { ticker, publication, from, to } = check.filters;
  const wanted = publication?.toLowerCase();
  const tracked = trackedEntries(await brandServices(organizationId, brandId));
  // A publication filter that names a publication (pub code or name) narrows the query to it; otherwise it may name a
  // portfolio inside one, which selectTrades matches.
  const named = wanted ? tracked.filter((e) => e.publication.code.toLowerCase() === wanted || e.publication.name.toLowerCase().includes(wanted)) : [];
  const entries = named.length ? named : tracked;
  if (!entries.length) return { ok: true, trades: [] };
  const byService = new Map(entries.map((e) => [e.service.id, e.publication]));
  const rows = await tenantDb(organizationId).trackRecordTrade.findMany({
    where: {
      serviceId: { in: [...byService.keys()] },
      status: "CLOSED",
      closeDate: { not: null, ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) },
      ...(ticker ? { OR: [{ symbol: ticker }, { underlying: ticker }] } : {}),
    },
    orderBy: [{ closeDate: "desc" }],
    // Ranked answers look across more of the period than a newest-first list needs.
    take: check.filters.order === "recent" ? 200 : 2000,
    select: { serviceId: true, symbol: true, underlying: true, name: true, side: true, status: true, openDate: true, closeDate: true, entryPrice: true, exitPrice: true, returnPct: true, portfolio: true },
  });
  const flat: TradeRow[] = rows.map((t) => {
    const pub = byService.get(t.serviceId)!;
    return {
      symbol: t.symbol,
      underlying: t.underlying,
      name: t.name,
      direction: t.side,
      status: t.status,
      entryDate: t.openDate,
      entryPrice: t.entryPrice,
      exitDate: t.closeDate,
      exitPrice: t.exitPrice,
      portfolio: t.portfolio,
      publication: pub.name,
      publicationCode: pub.code,
      returnPct: t.returnPct,
    };
  });
  return { ok: true, trades: tradeAnswer(selectTrades(flat, check.filters)) };
}

