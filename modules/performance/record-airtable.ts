/**
 * Reading the shared Airtable (Portfolio Tracker base) into trades. The base has three tables: Portfolios (each
 * with a Pub Code), Positions (linked to a portfolio) and Trades (each opening or closing part of a position).
 * One position becomes one trade: entry is the weighted average opening price, exit the weighted average closing
 * price, the side comes from the first opening trade, and the weight is the opening weight (blank = 1).
 * A position with a close date and closing trades is closed. Cash and dividend lines are ignored. Pure.
 */
import { cellDate, cellNumber, cellText, daysBetween, describeSymbol, priceReturn, tradeKey, type ReadResult, type RecordTrade } from "./record-trade";

export type AirtableRecord = { id: string; fields: Record<string, unknown> };

/** Field names in the Portfolio Tracker base. */
export const AIRTABLE_FIELDS = {
  pubCode: "Pub Code",
  portfolioName: "Portfolio Name",
  positionName: "Position Name",
  positionPortfolio: "Portfolio Name (from Portfolio)",
  tradeGroup: "Trade Group",
  openDate: "Open Date",
  closeDate: "Close Date",
  gurus: "Position Guru(s)",
  symbols: "Associated Symbols String",
  parent: "Parent Position",
  symbol: "SYMBOL",
  tradeDate: "Trade Date",
  tradePrice: "Trade Price",
  action: "Action",
  openOrClose: "To Open or Close",
  investmentType: "Investment Type",
  weight: "Weight",
  weightEffective: "Weight: Effective",
} as const;

const F = AIRTABLE_FIELDS;

/** Distinct Pub Codes in the Portfolios table, with their portfolio names. */
export function pubCodesFromPortfolios(records: readonly AirtableRecord[]): { code: string; portfolios: string[] }[] {
  const byCode = new Map<string, Set<string>>();
  for (const record of records) {
    const code = cellText(record.fields[F.pubCode]).toUpperCase();
    if (!code) continue;
    const name = cellText(record.fields[F.portfolioName]);
    if (!byCode.has(code)) byCode.set(code, new Set());
    if (name) byCode.get(code)!.add(name);
  }
  return [...byCode.entries()].map(([code, names]) => ({ code, portfolios: [...names].sort() })).sort((a, b) => a.code.localeCompare(b.code));
}

/** Trades grouped by the position they belong to. */
export function tradesByPosition(trades: readonly AirtableRecord[]): Map<string, AirtableRecord[]> {
  const out = new Map<string, AirtableRecord[]>();
  for (const trade of trades) {
    const links = trade.fields[F.parent];
    for (const link of Array.isArray(links) ? links : []) {
      const id = typeof link === "string" ? link : cellText((link as { id?: unknown })?.id);
      if (!id) continue;
      if (!out.has(id)) out.set(id, []);
      out.get(id)!.push(trade);
    }
  }
  return out;
}

export type PortfolioChoice = { include: boolean; label: string };

function weightOf(trade: AirtableRecord): number {
  const w = cellNumber(trade.fields[F.weightEffective]) ?? cellNumber(trade.fields[F.weight]);
  return w !== null && w > 0 ? w : 1;
}

function averagePrice(trades: readonly AirtableRecord[]): number | null {
  let sum = 0;
  let weights = 0;
  for (const t of trades) {
    const price = cellNumber(t.fields[F.tradePrice]);
    if (price === null || price <= 0) continue;
    const w = weightOf(t);
    sum += price * w;
    weights += w;
  }
  return weights > 0 ? sum / weights : null;
}

/** Positions (with their trades) → trades for one publication. `choices` renames, merges or leaves out portfolios. */
export function readAirtablePositions(
  positions: readonly AirtableRecord[],
  trades: ReadonlyMap<string, readonly AirtableRecord[]>,
  choices: Readonly<Record<string, PortfolioChoice>> = {},
): ReadResult {
  const out: RecordTrade[] = [];
  const issues: ReadResult["issues"] = [];
  const seen = new Map<string, number>();
  for (const position of positions) {
    const portfolioRaw = cellText(position.fields[F.positionPortfolio]) || cellText(position.fields[F.tradeGroup]) || "Main Portfolio";
    const choice = choices[portfolioRaw];
    if (choice && !choice.include) continue;
    const portfolio = choice?.label?.trim() || portfolioRaw;
    const name = cellText(position.fields[F.positionName]) || position.id;
    const own = (trades.get(position.id) ?? []).filter((t) => {
      const type = cellText(t.fields[F.investmentType]).toLowerCase();
      return type !== "cash" && type !== "dividend" && cellText(t.fields[F.symbol]) !== "";
    });
    const opens = own.filter((t) => (cellText(t.fields[F.openOrClose]) || "Open").toLowerCase() === "open");
    const closes = own.filter((t) => cellText(t.fields[F.openOrClose]).toLowerCase() === "close");
    const firstSymbol = cellText((opens[0] ?? own[0])?.fields[F.symbol]).toUpperCase() || cellText(position.fields[F.symbols]).split(/[,\s]/)[0]?.toUpperCase() || "";
    const openDate = cellDate(position.fields[F.openDate]) ?? cellDate(opens[0]?.fields[F.tradeDate]);
    if (!openDate) {
      issues.push({ tab: portfolio, row: 0, symbol: firstSymbol || name, reason: "No open date" });
      continue;
    }
    if (!firstSymbol) {
      issues.push({ tab: portfolio, row: 0, symbol: name, reason: "No trades with a symbol" });
      continue;
    }
    const side: RecordTrade["side"] = cellText(opens[0]?.fields[F.action]).toLowerCase() === "sell" ? "SHORT" : "LONG";
    const entry = averagePrice(opens);
    const exit = averagePrice(closes);
    const closeDate = cellDate(position.fields[F.closeDate]);
    const closed = closeDate !== null && closes.length > 0;
    const returnPct = closed ? priceReturn(entry, exit, side) : null;
    if (closed && returnPct === null) {
      issues.push({ tab: portfolio, row: 0, symbol: firstSymbol, reason: "Closed but its trades have no prices" });
      continue;
    }
    const described = describeSymbol(firstSymbol);
    const gurus = position.fields[F.gurus];
    const editor = cellText(gurus) || null;
    const weight = opens.length ? opens.reduce((a, t) => a + weightOf(t), 0) : 1;
    out.push({
      sourceKey: tradeKey(["airtable", position.id], seen),
      tab: portfolio,
      row: 0,
      portfolio,
      editor,
      name: described.assetType === "OPTION" ? described.name : name.toUpperCase().startsWith(firstSymbol) ? name : `${firstSymbol} · ${name}`,
      symbol: firstSymbol,
      underlying: described.underlying,
      assetType: own.length > 1 && described.assetType === "OPTION" ? "OPTION" : described.assetType,
      side,
      status: closed ? "CLOSED" : "OPEN",
      openDate,
      closeDate: closed ? closeDate : null,
      entryPrice: entry,
      exitPrice: closed ? exit : null,
      returnPct,
      weight,
      premiumCapture: null,
      holdDays: closed && closeDate ? daysBetween(openDate, closeDate) : null,
      airtableId: position.id,
    });
  }
  return { trades: out, issues };
}
