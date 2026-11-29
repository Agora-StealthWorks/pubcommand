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

/** Which column holds each field when this row is a header row (Symbol, Open date and one more), else null. */
export function headerColumns(row: readonly unknown[], overrides: Partial<Record<SheetField, string>> = {}): ColumnMap | null {
  const normalized = row.map((cell) => normalizeHeader(cellText(cell)));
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
  return Object.keys(columns).length >= 3 && columns.symbol !== undefined && columns.openDate !== undefined ? columns : null;
}

/** The first header row (in the top 20) and which column holds each field. Overrides are header names chosen in Settings. */
export function findColumns(rows: readonly (readonly unknown[])[], overrides: Partial<Record<SheetField, string>> = {}): { headerRow: number; columns: ColumnMap; headers: string[] } | null {
  const limit = Math.min(rows.length, 20);
  for (let r = 0; r < limit; r++) {
    const columns = headerColumns(rows[r] ?? [], overrides);
    if (columns) return { headerRow: r, columns, headers: (rows[r] ?? []).map((cell) => cellText(cell)) };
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
  const { headerRow } = found;
  // A tab can hold more than one block (e.g. trades, then fills below with their own header row): a later header
  // row switches the columns for the rows under it.
  let columns = found.columns;
  const aliases = new Map(Object.entries(options.editorAliases ?? {}).map(([k, v]) => [k.trim().toLowerCase(), v.trim()]));
  const get = (row: readonly unknown[], field: SheetField) => (columns[field] === undefined ? undefined : row[columns[field]!]);
  const trades: RecordTrade[] = [];
  const issues: ReadResult["issues"] = [];
  const seen = new Map<string, number>();

  for (let r = headerRow + 1; r < rows.length; r++) {
    const row = rows[r] ?? [];
    const sheetRow = r + 1;
    const nextHeader = headerColumns(row, options.overrides);
    if (nextHeader) {
      columns = nextHeader;
      continue;
    }
    const symbolRaw = cellText(get(row, "symbol")).toUpperCase();
    if (!symbolRaw) continue;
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

// ----------------------------------------------------------------------------- whole spreadsheets

/** A tab that holds every trade (read first, so its copy of a trade is the one kept). */
const WHOLE_RECORD_TAB = /^(since\s*inception|inception|all(\s*trades)?|closed(\s*trades)?|trades|track\s*record|history|archive)$/i;
/** A tab named for a period: its trades are the same trades as the whole record, under the main portfolio. */
const PERIOD_TAB = /^(mtd|ytd|qtd|wtd|month\s*to\s*date|year\s*to\s*date|this\s*(week|month|year)|last\s*(week|month|year)|(19|20)\d{2}|q[1-4](\s*(19|20)\d{2})?|(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s*((19|20)?\d{2})?|open(\s*positions)?|current)$/i;

/** The portfolio a tab's trades belong to when Settings say nothing: "Main" for whole-record and period tabs, else the tab's name. */
export function tabPortfolio(tab: string): string {
  const name = tab.trim();
  return WHOLE_RECORD_TAB.test(name) || PERIOD_TAB.test(name) ? "Main" : name;
}

export type TabSetting = { tab: string; portfolio?: string; inHeadline?: boolean; include?: boolean };
export type DetectedTab = { tab: string; read: boolean; trades: number; portfolio: string; inHeadline: boolean; note: string | null };

/**
 * Every tab of a spreadsheet → trades. Each tab with a trade list (a header row with Symbol and Open date) is read;
 * tabs without one (summaries, notes, charts) are skipped quietly. A trade that appears on more than one tab (the
 * whole record and a period tab) is counted once, from the whole-record tab. Settings can leave a tab out, rename
 * its portfolio or keep it out of the headline numbers; tabs they do not mention are read with the defaults.
 */
export function readSheetWorkbook(
  tabs: readonly { name: string; rows: readonly (readonly unknown[])[] }[],
  settings: readonly TabSetting[] = [],
  options: SheetReadOptions = {},
): ReadResult & { tabs: DetectedTab[] } {
  const byName = new Map(settings.map((s) => [s.tab.trim(), s]));
  const order = [...tabs].sort((a, b) => Number(!WHOLE_RECORD_TAB.test(a.name.trim())) - Number(!WHOLE_RECORD_TAB.test(b.name.trim())));
  const seen = new Set<string>();
  const trades: RecordTrade[] = [];
  const issues: ReadResult["issues"] = [];
  const detected = new Map<string, DetectedTab>();
  for (const tab of order) {
    const name = tab.name.trim();
    const setting = byName.get(name);
    const portfolio = setting?.portfolio?.trim() || tabPortfolio(name);
    const inHeadline = setting?.inHeadline !== false;
    if (setting?.include === false) {
      detected.set(name, { tab: name, read: false, trades: 0, portfolio, inHeadline, note: "Left out in Settings" });
      continue;
    }
    if (!findColumns(tab.rows, options.overrides)) {
      detected.set(name, { tab: name, read: false, trades: 0, portfolio, inHeadline, note: "No trade list (no Symbol and Open date columns)" });
      continue;
    }
    const result = readSheetTab({ tab: name, portfolio }, tab.rows, options);
    const keyOf = (t: RecordTrade) => [t.symbol, t.openDate, t.closeDate ?? "", t.returnPct === null ? "" : t.returnPct.toFixed(4)].join("|");
    const fresh = result.trades.filter((t) => !seen.has(keyOf(t)));
    const duplicates = result.trades.length - fresh.length;
    for (const t of result.trades) seen.add(keyOf(t));
    trades.push(...fresh);
    issues.push(...result.issues);
    detected.set(name, { tab: name, read: true, trades: fresh.length, portfolio, inHeadline, note: duplicates ? `${duplicates} trades already on another tab, counted once` : null });
  }
  // Report tabs in the spreadsheet's own order.
  return { trades, issues, tabs: tabs.map((t) => detected.get(t.name.trim())!).filter(Boolean) };
}
