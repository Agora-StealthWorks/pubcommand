import { brandServices, tradesFor, trackedEntries } from "../trackrecord/record/data";
import { checkTradeQuery, selectTrades, tradeAnswer, type TradeQuery, type TradeRow } from "../../../../../modules/support/trades";

/**
 * Track-record lookups for finance brands, read live from the official publication records
 * (Track Record → Overview: track_record_trades, synced from Airtable or the publication's sheet).
 * Active, tracked publications of the brand only; closed trades only; the record's own return.
 * The rules (no ranking, a filter required, ordered by close date) live in modules/support/trades.ts.
 */
export async function lookupTrades(organizationId: string, brandId: string, query: TradeQuery): Promise<{ ok: true; trades: ReturnType<typeof tradeAnswer> } | { ok: false; message: string }> {
  const check = checkTradeQuery(query);
  if (!check.ok) return check;
  const entries = trackedEntries(await brandServices(organizationId, brandId));
  const byService = await tradesFor(organizationId, entries.map((e) => e.service.id));
  const flat: TradeRow[] = entries.flatMap((e) =>
    (byService.get(e.service.id) ?? [])
      .filter((t) => t.status === "CLOSED" && t.closeDate)
      .map((t) => ({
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
        publication: e.publication.name,
        publicationCode: e.publication.code,
        returnPct: t.returnPct,
      })),
  );
  return { ok: true, trades: tradeAnswer(selectTrades(flat, check.filters)) };
}
