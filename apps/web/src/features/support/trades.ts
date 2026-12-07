import { tenantDb } from "@pubcommand/db";
import { brandServices, trackedEntries } from "../trackrecord/record/data";
import { checkTradeQuery, selectTrades, tradeAnswer, type TradeQuery, type TradeRow } from "../../../../../modules/support/trades";

/**
 * Track-record lookups for finance brands, read live from the official publication records
 * (Track Record → Overview: track_record_trades, synced from Airtable or the publication's sheet).
 * Active, tracked publications of the brand only; closed trades only; the record's own return.
 * Filtered in the database; the rules (no ranking, recent closes when unfiltered, ordered by close date) live in
 * modules/support/trades.ts.
 */
export async function lookupTrades(organizationId: string, brandId: string, query: TradeQuery): Promise<{ ok: true; trades: ReturnType<typeof tradeAnswer> } | { ok: false; message: string }> {
  const check = checkTradeQuery(query);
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
    take: 200,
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

