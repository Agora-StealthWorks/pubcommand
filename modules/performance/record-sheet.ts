/**
 * Reading a publication's Google Sheet tab into trades. The header row is found by name (the first row in the
 * top 20 with at least three known headers), each field matched to a column by its usual names or by a header
 * the publication set in Settings. Every row with a symbol and an open date is a trade; a row with a close date
 * is closed. The sheet's own return is used when it has one, otherwise it is worked out from entry and exit.
 * Rows that look like trades but cannot be read are reported, never guessed at. Pure.
 */
import {
  cellDate,
  cellNumber,
  cellReturn,
  cellText,
  daysBetween,
  describeSymbol,
  priceReturn,
  tradeKey,
  type ReadResult,
  type RecordTrade,
} from "./record-trade";

export const SHEET_FIELDS = [
  "symbol",
  "name",
  "openDate",
  "closeDate",
  "entry",
  "exit",
  "returnPct",
  "weight",
  "editor",
  "portfolio",
  "status",
  "side",
  "holdDays",
  "premium",
] as const;
export type SheetField = (typeof SHEET_FIELDS)[number];

export const FIELD_LABELS: Record<SheetField, string> = {
  symbol: "Symbol",
  name: "Name",
  openDate: "Open date",
  closeDate: "Close date",
  entry: "Entry price",
  exit: "Exit price",
  returnPct: "Return %",
  weight: "Weight",
  editor: "Editor",
  portfolio: "Portfolio",
  status: "Status",
  side: "Side",
  holdDays: "Days held",
  premium: "Premium captured",
};

/** Usual header names, normalized (lower case, letters, digits and % only). Earlier names win. */
const SYNONYMS: Record<SheetField, string[]> = {
  symbol: ["symbol", "ticker", "occsymbol", "optionsymbol", "occ", "tickersymbol"],
  name: ["name", "positionname", "position", "trade", "description", "company", "security"],
  openDate: ["opendate", "entrydate", "buydate", "dateopened", "opened", "datein", "recdate", "recommendeddate"],
  closeDate: ["closedate", "exitdate", "selldate", "dateclosed", "closed", "dateout"],
  entry: ["entryprice", "entry", "buyprice", "openprice", "avgbuy", "costbasis", "wavgbuy"],
  exit: ["exitprice", "exit", "sellprice", "closeprice", "avgsell", "wavgsell"],
  returnPct: ["return%", "gain%", "%gain", "netreturn%", "%return", "pl%", "p&l%", "return", "gain", "totalreturn", "netreturn"],
  weight: ["weight", "positionweight", "sizeweight", "weighting"],
  editor: ["editor", "guru", "analyst", "owner", "bk", "b/k", "expert", "editors"],
  portfolio: ["portfolio", "book", "subportfolio", "tradegroup", "service"],
  status: ["status", "positionstatus"],
  side: ["side", "direction", "longshort", "positiontype"],
  holdDays: ["holddays", "daysheld", "holdtime", "duration", "days", "holdingperiod"],
  premium: ["premiumcapture", "premiumcaptured", "premium%"],
};

export function normalizeHeader(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9%&/]/g, "").replace(/\//g, "");
}

export type ColumnMap = Partial<Record<SheetField, number>>;

/** The header row and which column holds each field. Overrides are header names chosen in Settings. */
export function findColumns(rows: readonly (readonly unknown[])[], overrides: Partial<Record<SheetField, string>> = {}): { headerRow: number; columns: ColumnMap; headers: string[] } | null {
  const limit = Math.min(rows.length, 20);
  for (let r = 0; r < limit; r++) {
    const headers = (rows[r] ?? []).map((cell) => cellText(cell));
    const normalized = headers.map(normalizeHeader);
    const columns: ColumnMap = {};
    for (const field of SHEET_FIELDS) {
      const override = overrides[field];
      if (override) {
        const i = normalized.indexOf(normalizeHeader(override));
        if (i >= 0) {
          columns[field] = i;
          continue;
        }
      }
      for (const name of SYNONYMS[field].map(normalizeHeader)) {
        const i = normalized.findIndex((h, index) => h === name && !Object.values(columns).includes(index));
        if (i >= 0) {
          columns[field] = i;
          break;
        }
      }
    }
    const found = Object.keys(columns).length;
    if (found >= 3 && columns.symbol !== undefined && columns.openDate !== undefined) return { headerRow: r, columns, headers };
  }
  return null;
}

export type SheetTabConfig = {
  tab: string;
  /** Portfolio name for this tab's trades when the sheet has no portfolio column. */
  portfolio: string;
};

export type SheetReadOptions = {
  overrides?: Partial<Record<SheetField, string>>;
  /** Editor shorthand → full name ("B" → "Bryan Bottarelli"), matched without case. */
  editorAliases?: Record<string, string>;
};

/** One tab's rows → trades and issues. */
export function readSheetTab(config: SheetTabConfig, rows: readonly (readonly unknown[])[], options: SheetReadOptions = {}): ReadResult {
  const found = findColumns(rows, options.overrides);
  if (!found) {
    return { trades: [], issues: [{ tab: config.tab, row: 0, symbol: "", reason: "No header row with Symbol and Open date columns in the first 20 rows" }] };
  }
  const { headerRow, columns } = found;
  const aliases = new Map(Object.entries(options.editorAliases ?? {}).map(([k, v]) => [k.trim().toLowerCase(), v.trim()]));
  const get = (row: readonly unknown[], field: SheetField) => (columns[field] === undefined ? undefined : row[columns[field]!]);
  const trades: RecordTrade[] = [];
  const issues: ReadResult["issues"] = [];
  const seen = new Map<string, number>();

  for (let r = headerRow + 1; r < rows.length; r++) {
    const row = rows[r] ?? [];
    const sheetRow = r + 1;
    const symbolRaw = cellText(get(row, "symbol")).toUpperCase();
    if (!symbolRaw || normalizeHeader(symbolRaw) === normalizeHeader(found.headers[columns.symbol!] ?? "")) continue;
    if (/^(total|average|summary|count)\b/i.test(symbolRaw)) continue;
    const openDate = cellDate(get(row, "openDate"));
    if (!openDate) {
      issues.push({ tab: config.tab, row: sheetRow, symbol: symbolRaw, reason: "No open date" });
      continue;
    }
    const statusText = cellText(get(row, "status")).toLowerCase();
    let closeDate = cellDate(get(row, "closeDate"));
    const sideText = cellText(get(row, "side")).toLowerCase();
    const side: RecordTrade["side"] = /short|sell|sold|put sell|^s$/.test(sideText) ? "SHORT" : "LONG";
    const entry = cellNumber(get(row, "entry"));
    const exit = cellNumber(get(row, "exit"));
    let returnPct = cellReturn(get(row, "returnPct"));
    if (statusText.startsWith("open") || statusText === "active") closeDate = null;
    const closed = closeDate !== null || statusText.startsWith("closed");
    if (closed && returnPct === null) returnPct = priceReturn(entry, exit, side);
    if (closed && (returnPct === null || !closeDate)) {
      issues.push({ tab: config.tab, row: sheetRow, symbol: symbolRaw, reason: !closeDate ? "Closed but no close date" : "Closed but no return and no entry/exit prices" });
      continue;
    }
    const described = describeSymbol(symbolRaw);
    const nameCell = cellText(get(row, "name"));
    const editorRaw = cellText(get(row, "editor"));
    const editor = editorRaw ? (aliases.get(editorRaw.toLowerCase()) ?? editorRaw) : null;
    const portfolio = cellText(get(row, "portfolio")) || config.portfolio;
    const weight = cellNumber(get(row, "weight"));
    const holdCell = cellNumber(get(row, "holdDays"));
    const holdDays = closed && closeDate ? (holdCell !== null ? Math.round(holdCell) : daysBetween(openDate, closeDate)) : null;
    trades.push({
      sourceKey: tradeKey([config.tab, symbolRaw, openDate, closed ? closeDate : "", returnPct === null ? "" : returnPct.toFixed(6)], seen),
      tab: config.tab,
      row: sheetRow,
      portfolio,
      editor,
      name: nameCell && described.assetType === "STOCK" && nameCell.toUpperCase() !== symbolRaw ? `${symbolRaw} · ${nameCell}` : described.name,
      symbol: symbolRaw,
      underlying: described.underlying,
      assetType: described.assetType,
      side,
      status: closed ? "CLOSED" : "OPEN",
      openDate,
      closeDate: closed ? closeDate : null,
      entryPrice: entry,
      exitPrice: closed ? exit : null,
      returnPct: closed ? returnPct : null,
      weight: weight !== null && weight > 0 ? weight : 1,
      premiumCapture: cellReturn(get(row, "premium")),
      holdDays,
      airtableId: null,
    });
  }
  return { trades, issues };
}
