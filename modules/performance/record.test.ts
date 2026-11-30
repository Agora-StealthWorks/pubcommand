import { describe, expect, it } from "vitest";
import { pubCodesFromPortfolios, readAirtablePositions, tradesByPosition } from "./record-airtable";
import { findColumns, readSheetTab } from "./record-sheet";
import type { computeStats} from "./record-stats";
import { benchmarkReturn, marketChanges, periodRange, statsByGroup, statsByPeriod } from "./record-stats";
import { cellDate, cellNumber, cellReturn, describeSymbol, priceReturn } from "./record-trade";

describe("cell parsing", () => {
  it("reads numbers, percents and dates the way sheets hold them", () => {
    expect(cellNumber("$1,234.50")).toBe(1234.5);
    expect(cellNumber("(5.2)")).toBe(-5.2);
    expect(cellNumber("-")).toBeNull();
    expect(cellReturn("25%")).toBe(0.25);
    expect(cellReturn("-3.5%")).toBeCloseTo(-0.035);
    expect(cellReturn(0.4)).toBe(0.4);
    expect(cellDate("10/23/2026")).toBe("2026-10-23");
    expect(cellDate("10/23/26")).toBe("2026-10-23");
    expect(cellDate("2026-02-30")).toBeNull();
    expect(cellDate(46318)).toBe("2026-10-23");
  });

  it("describes option symbols and works out returns from prices", () => {
    expect(describeSymbol("AAPL261023C00347500")).toEqual({ name: "AAPL $347.50 Call · exp 10/23/26", underlying: "AAPL", assetType: "OPTION" });
    expect(describeSymbol("NVDA").assetType).toBe("STOCK");
    expect(priceReturn(10, 15, "LONG")).toBeCloseTo(0.5);
    expect(priceReturn(10, 5, "SHORT")).toBeCloseTo(0.5);
    expect(priceReturn(0, 5, "LONG")).toBeNull();
  });
});

describe("Google Sheet tabs", () => {
  const rows = [
    ["War Room track record"],
    [],
    ["Trade Group", "Symbol", "B/K", "Open Date", "Close Date", "Entry", "Exit", "Gain %", "Weight"],
    ["Options", "AAPL261023C00347500", "B", "10/1/2026", "10/20/2026", 2, 3, "50%", 1],
    ["Stocks", "NVDA", "K", "9/1/2026", "", 100, "", "", 0.5],
    ["Stocks", "TSLA", "K", "9/5/2026", "9/25/2026", 200, 180, "", ""],
    ["Stocks", "MSFT", "B", "", "9/25/2026", 200, 180, "-10%", ""],
    ["Total", "", "", "", "", "", "", "", ""],
  ];

  it("finds the header row by name", () => {
    const found = findColumns(rows);
    expect(found?.headerRow).toBe(2);
    expect(found?.columns.returnPct).toBe(7);
    expect(found?.columns.editor).toBe(2);
    expect(found?.columns.portfolio).toBe(0);
  });

  it("reads closed and open trades, maps editors and reports rows it cannot read", () => {
    const result = readSheetTab({ tab: "Since Inception", portfolio: "Main" }, rows, { editorAliases: { b: "Bryan Bottarelli", K: "Karim Rahemtulla" } });
    expect(result.trades).toHaveLength(3);
    const [aapl, nvda, tsla] = result.trades;
    expect(aapl).toMatchObject({ status: "CLOSED", returnPct: 0.5, editor: "Bryan Bottarelli", portfolio: "Options", holdDays: 19, assetType: "OPTION" });
    expect(nvda).toMatchObject({ status: "OPEN", returnPct: null, weight: 0.5, editor: "Karim Rahemtulla" });
    expect(tsla!.returnPct).toBeCloseTo(-0.1);
    expect(result.issues).toEqual([{ tab: "Since Inception", row: 7, symbol: "MSFT", reason: "No open date" }]);
  });

  it("uses a header chosen in Settings and gives the same keys on a re-read", () => {
    const custom = [["Ticker", "Bought", "Sold", "Result"], ["XYZ", "1/2/2026", "2/2/2026", "12%"]];
    const overrides = { openDate: "Bought", closeDate: "Sold", returnPct: "Result" };
    const a = readSheetTab({ tab: "T", portfolio: "Main" }, custom, { overrides });
    const b = readSheetTab({ tab: "T", portfolio: "Main" }, custom, { overrides });
    expect(a.trades[0]).toMatchObject({ symbol: "XYZ", returnPct: 0.12, closeDate: "2026-02-02" });
    expect(a.trades[0]!.sourceKey).toBe(b.trades[0]!.sourceKey);
  });

  it("says so when a tab has no recognizable header", () => {
    expect(readSheetTab({ tab: "Notes", portfolio: "" }, [["hello"]]).issues[0]!.reason).toMatch(/No header row/);
  });
});

describe("shared Airtable", () => {
  const portfolios = [
    { id: "p1", fields: { "Pub Code": "MTA", "Portfolio Name": "Main Stock & Option Portfolio" } },
    { id: "p2", fields: { "Pub Code": "XAI", "Portfolio Name": "Main Portfolio" } },
    { id: "p3", fields: { "Pub Code": "xai", "Portfolio Name": "AI Theme" } },
  ];
  const positions = [
    { id: "rec1", fields: { "Position Name": "Apple", "Portfolio Name (from Portfolio)": "Main Portfolio", "Open Date": "2026-01-05", "Close Date": "2026-03-05", "Position Guru(s)": ["Matt McCall"] } },
    { id: "rec2", fields: { "Position Name": "Nvidia", "Portfolio Name (from Portfolio)": "AI Theme", "Open Date": "2026-02-01" } },
    { id: "rec3", fields: { "Position Name": "Skip me", "Portfolio Name (from Portfolio)": "Old" , "Open Date": "2026-02-01"} },
  ];
  const trades = [
    { id: "t1", fields: { "Parent Position": ["rec1"], SYMBOL: "AAPL", "Trade Price": 100, Action: "Buy", "To Open or Close": "Open", "Weight": 0.5 } },
    { id: "t2", fields: { "Parent Position": ["rec1"], SYMBOL: "AAPL", "Trade Price": 110, Action: "Buy", "To Open or Close": "Open", "Weight": 0.5 } },
    { id: "t3", fields: { "Parent Position": ["rec1"], SYMBOL: "AAPL", "Trade Price": 126, Action: "Sell", "To Open or Close": "Close" } },
    { id: "t4", fields: { "Parent Position": [{ id: "rec2" }], SYMBOL: "NVDA", "Trade Price": 50, Action: "Buy", "To Open or Close": "Open" } },
    { id: "t5", fields: { "Parent Position": ["rec2"], SYMBOL: "CASH", "Investment Type": "Cash", "Trade Price": 1 } },
    { id: "t6", fields: { "Parent Position": ["rec3"], SYMBOL: "OLD", "Trade Price": 5, "To Open or Close": "Open" } },
  ];

  it("lists each Pub Code once with its portfolios", () => {
    expect(pubCodesFromPortfolios(portfolios)).toEqual([
      { code: "MTA", portfolios: ["Main Stock & Option Portfolio"] },
      { code: "XAI", portfolios: ["AI Theme", "Main Portfolio"] },
    ]);
  });

  it("turns positions into trades with weighted entry and exit, and honours portfolio choices", () => {
    const result = readAirtablePositions(positions, tradesByPosition(trades), { "AI Theme": { include: true, label: "Main Portfolio" }, Old: { include: false, label: "" } });
    expect(result.trades).toHaveLength(2);
    const [apple, nvidia] = result.trades;
    expect(apple).toMatchObject({ status: "CLOSED", entryPrice: 105, exitPrice: 126, editor: "Matt McCall", weight: 1, holdDays: 59, airtableId: "rec1" });
    expect(apple!.returnPct).toBeCloseTo(0.2);
    expect(nvidia).toMatchObject({ status: "OPEN", portfolio: "Main Portfolio", symbol: "NVDA" });
  });
});

describe("stats", () => {
  const today = "2026-11-25"; // a Wednesday
  const t = (closeDate: string | null, returnPct: number | null, extra: Partial<Parameters<typeof computeStats>[0][number]> = {}) => ({
    returnPct,
    weight: 1,
    holdDays: 10,
    openDate: "2026-01-02",
    closeDate,
    status: closeDate ? "CLOSED" : "OPEN",
    name: "X",
    symbol: "X",
    ...extra,
  });

  it("puts trades in the week, month, year and inception by close date", () => {
    expect(periodRange("week", today)).toEqual({ start: "2026-11-23", end: today });
    expect(periodRange("lastWeek", today)).toEqual({ start: "2026-11-16", end: "2026-11-22" });
    const stats = statsByPeriod([t("2026-11-24", 0.1), t("2026-11-18", -0.05), t("2026-03-01", 0.3, { weight: 3 }), t(null, null)], today);
    expect(stats.week.closed).toBe(1);
    expect(stats.lastWeek.closed).toBe(1);
    expect(stats.month.closed).toBe(2);
    expect(stats.year).toMatchObject({ closed: 3, winners: 2, opened: 4 });
    expect(stats.year.avgReturn).toBeCloseTo(0.35 / 3);
    expect(stats.year.weightedAvgReturn).toBeCloseTo((0.1 - 0.05 + 0.9) / 5);
    expect(stats.year.best?.returnPct).toBe(0.3);
    expect(stats.inception.winRate).toBeCloseTo(2 / 3);
  });

  it("groups by editor and leaves blank editors out", () => {
    const groups = statsByGroup([t("2026-11-24", 0.1, { editor: "Bryan" }), t("2026-11-24", 0.2, { editor: "Bryan" }), t("2026-11-24", 0.3, { editor: "" })], (x) => x.editor, "year", today);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ group: "Bryan", stats: { closed: 2 } });
  });

  it("measures the benchmark over the same days and the market strip", () => {
    const bars = [
      { date: "2026-01-02", close: 100 },
      { date: "2026-10-30", close: 108 },
      { date: "2026-11-20", close: 110 },
      { date: "2026-11-24", close: 121 },
    ];
    expect(benchmarkReturn(bars, "2026-01-02", "2026-11-24")).toBeCloseTo(0.21);
    expect(benchmarkReturn(bars, "2025-12-01", "2026-11-24")).toBeNull();
    const strip = marketChanges(bars, today);
    expect(strip.last).toBe(121);
    expect(strip.week).toBeCloseTo(0.1);
    expect(strip.month).toBeCloseTo(121 / 108 - 1);
  });
});

describe("Brain note", () => {
  it("summarizes periods and editors without listing losers", async () => {
    const { recordBrainNote, statsByPeriod: byPeriod, statsByGroup: byGroup } = await import("./record-stats");
    const trades = [
      { returnPct: 0.2, weight: 1, holdDays: 5, openDate: "2026-11-01", closeDate: "2026-11-24", status: "CLOSED", name: "A", symbol: "A", editor: "Bryan" },
      { returnPct: -0.1, weight: 1, holdDays: 5, openDate: "2026-11-01", closeDate: "2026-11-24", status: "CLOSED", name: "B", symbol: "B", editor: "Karim" },
    ];
    const note = recordBrainNote({ publication: "The War Room", code: "WAR", kind: "HYBRID", weighted: false, stats: byPeriod(trades, "2026-11-25"), editors: byGroup(trades, (t) => t.editor, "inception", "2026-11-25"), today: "2026-11-25" });
    expect(note.title).toBe("Track record: The War Room");
    expect(note.body).toContain("This Week: 2 closed trades, win rate 50.0%");
    expect(note.body).toContain("- Bryan: 1 closed");
    expect(note.body).not.toMatch(/loser|worst/i);
  });
});

describe("whole Google Sheets", () => {
  it("reads every tab with trades, skips the rest quietly and counts a trade once", async () => {
    const { readSheetWorkbook, tabPortfolio } = await import("./record-sheet");
    const header = ["Symbol", "Open Date", "Close Date", "Return %"];
    const tabs = [
      { name: "Summary Stats", rows: [["Win rate", "60%"], ["Trades", 3]] },
      { name: "MTD", rows: [header, ["AAPL", "11/2/2026", "11/20/2026", "10%"]] },
      { name: "Since Inception", rows: [["Track record"], header, ["AAPL", "11/2/2026", "11/20/2026", "10%"], ["TSLA", "1/5/2026", "2/5/2026", "-5%"]] },
      { name: "Put Sells", rows: [header, ["CLF", "3/1/2026", "4/1/2026", "8%"]] },
      { name: "Old Book", rows: [header, ["XYZ", "3/1/2020", "4/1/2020", "8%"]] },
    ];
    const result = readSheetWorkbook(tabs, [{ tab: "Old Book", include: false }, { tab: "Put Sells", inHeadline: false }]);
    expect(result.trades.map((t) => [t.symbol, t.tab, t.portfolio])).toEqual([
      ["AAPL", "Since Inception", "Main"],
      ["TSLA", "Since Inception", "Main"],
      ["CLF", "Put Sells", "Put Sells"],
    ]);
    expect(result.issues).toEqual([]);
    expect(result.tabs.map((t) => [t.tab, t.read, t.trades])).toEqual([
      ["Summary Stats", false, 0],
      ["MTD", true, 0],
      ["Since Inception", true, 2],
      ["Put Sells", true, 1],
      ["Old Book", false, 0],
    ]);
    expect(result.tabs.find((t) => t.tab === "MTD")?.note).toMatch(/counted once/);
    expect(result.tabs.find((t) => t.tab === "Put Sells")?.inHeadline).toBe(false);
    expect(tabPortfolio("2025")).toBe("Main");
    expect(tabPortfolio("Strangles")).toBe("Strangles");
  });

  it("follows a second header row further down a tab", async () => {
    const { readSheetTab } = await import("./record-sheet");
    const rows = [
      ["Symbol", "Open Date", "Close Date", "Return %"],
      ["AAPL", "1/2/2026", "1/9/2026", "5%"],
      [],
      ["Direction", "OCC Symbol", "Entry Date", "Exit Date", "Net Return %"],
      ["Long", "NVDA260116C00150000", "1/5/2026", "1/12/2026", "20%"],
    ];
    const result = readSheetTab({ tab: "Since Inception", portfolio: "Main" }, rows);
    expect(result.trades.map((t) => [t.symbol, t.returnPct])).toEqual([
      ["AAPL", 0.05],
      ["NVDA260116C00150000", 0.2],
    ]);
  });
});
