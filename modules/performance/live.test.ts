import { describe, expect, it } from "vitest";
import { livePositionFromTrade, planLiveSync, RETURN_ONLY_NOTE, sourcePortfolios, tradesForPortfolio, type LiveExisting, type LiveTrade } from "./live";

const d = (iso: string) => new Date(`${iso}T00:00:00Z`);

function trade(over: Partial<LiveTrade> = {}): LiveTrade {
  return {
    sourceKey: "k1",
    portfolio: "Main",
    editor: null,
    name: "AAPL",
    symbol: "AAPL",
    underlying: "AAPL",
    assetType: "STOCK",
    side: "LONG",
    status: "OPEN",
    openDate: d("2026-10-01"),
    closeDate: null,
    entryPrice: 100,
    exitPrice: null,
    returnPct: null,
    weight: 1,
    ...over,
  };
}

const noEditor = () => null;

describe("livePositionFromTrade", () => {
  it("turns a stock trade into a priced position", () => {
    const r = livePositionFromTrade(trade(), null);
    expect(r.ok && r.data).toMatchObject({ symbol: "AAPL", assetType: "STOCK", priceSymbol: "AAPL", entryPrice: 100, status: "OPEN", exitPrice: null });
  });

  it("reads an OCC option symbol into an option priced by its OCC ticker", () => {
    const r = livePositionFromTrade(trade({ symbol: "AAPL261218C00200000", underlying: "AAPL", assetType: "OPTION", entryPrice: 5 }), null);
    expect(r.ok && r.data).toMatchObject({ symbol: "AAPL", assetType: "OPTION", optionRight: "CALL", strike: 200, priceSymbol: "O:AAPL261218C00200000" });
  });

  it("uses the source's return when a closed trade has no prices, and does not price it against the market", () => {
    const r = livePositionFromTrade(trade({ status: "CLOSED", entryPrice: null, closeDate: d("2026-10-20"), returnPct: 0.25 }), null);
    expect(r.ok && r.data).toMatchObject({ entryPrice: 100, exitPrice: 125, priceSymbol: null, notes: RETURN_ONLY_NOTE, status: "CLOSED" });
    const short = livePositionFromTrade(trade({ side: "SHORT", status: "CLOSED", entryPrice: 50, closeDate: d("2026-10-20"), returnPct: 0.1 }), null);
    expect(short.ok && short.data.exitPrice).toBe(45);
  });

  it("refuses an open trade without an entry price instead of guessing", () => {
    expect(livePositionFromTrade(trade({ entryPrice: null }), null)).toEqual({ ok: false, reason: "No entry price in the source." });
  });
});

describe("planLiveSync", () => {
  const existing = (over: Partial<LiveExisting>): LiveExisting => ({ id: "p1", sourceKey: "k1", editedAt: null, deletedAt: null, ...over });

  it("creates new trades, updates changed ones and removes trades that left the source", () => {
    const first = livePositionFromTrade(trade(), null);
    if (!first.ok) throw new Error("bad fixture");
    const plan = planLiveSync(
      [trade({ status: "CLOSED", closeDate: d("2026-10-20"), exitPrice: 120 }), trade({ sourceKey: "k2", symbol: "MSFT", underlying: "MSFT", name: "MSFT" })],
      [existing({ ...first.data }), existing({ id: "gone", sourceKey: "k9" })],
      noEditor,
    );
    expect(plan.create.map((c) => c.sourceKey)).toEqual(["k2"]);
    expect(plan.update).toEqual([{ id: "p1", data: { exitDate: d("2026-10-20"), exitPrice: 120, status: "CLOSED" } }]);
    expect(plan.remove).toEqual(["gone"]);
  });

  it("never overwrites or removes a position a person changed, and never brings back a deleted one", () => {
    const plan = planLiveSync(
      [trade({ exitPrice: 999, status: "CLOSED", closeDate: d("2026-10-20") }), trade({ sourceKey: "k3" })],
      [existing({ editedAt: d("2026-11-01") }), existing({ id: "deleted", sourceKey: "k3", deletedAt: d("2026-11-02") }), existing({ id: "edited-gone", sourceKey: "k8", editedAt: d("2026-11-01") })],
      noEditor,
    );
    expect(plan).toMatchObject({ create: [], update: [], remove: [], keptEdited: 2 });
  });

  it("leaves positions added in PubCommand alone and lists unreadable trades", () => {
    const plan = planLiveSync([trade({ entryPrice: null })], [existing({ id: "local", sourceKey: null })], noEditor);
    expect(plan.remove).toEqual([]);
    expect(plan.skipped).toEqual([{ sourceKey: "k1", symbol: "AAPL", reason: "No entry price in the source." }]);
  });

  it("finds a position again when its trade's key changed (a sheet trade closed) instead of rebuilding it", () => {
    const first = livePositionFromTrade(trade({ sourceKey: "Main|AAPL|2026-10-01|||1" }), null);
    if (!first.ok) throw new Error("bad fixture");
    const closed = trade({ sourceKey: "Main|AAPL|2026-10-01|2026-10-20|0.2|1", status: "CLOSED", closeDate: d("2026-10-20"), exitPrice: 120 });
    const plan = planLiveSync([closed], [existing({ ...first.data, sourceKey: "Main|AAPL|2026-10-01|||1" })], noEditor);
    expect(plan.rekey).toEqual([{ id: "p1", sourceKey: closed.sourceKey }]);
    expect(plan.create).toEqual([]);
    expect(plan.remove).toEqual([]);
    expect(plan.update[0]).toMatchObject({ id: "p1", data: { status: "CLOSED", exitPrice: 120 } });
    // A person's edited position is found too, so no second copy is created.
    const edited = planLiveSync([closed], [existing({ ...first.data, sourceKey: "old", editedAt: d("2026-11-01") })], noEditor);
    expect(edited).toMatchObject({ create: [], remove: [], keptEdited: 1, rekey: [{ id: "p1", sourceKey: closed.sourceKey }] });
  });

  it("credits the editor the resolver finds", () => {
    const plan = planLiveSync([trade({ editor: "Bryan Bottarelli" })], [], (name) => (name === "Bryan Bottarelli" ? "ed-1" : null));
    expect(plan.create[0]!.editorId).toBe("ed-1");
  });
});

describe("source portfolios", () => {
  it("filters by the followed portfolio (case-insensitive) and counts trades per portfolio", () => {
    const trades = [trade({ portfolio: "Main" }), trade({ portfolio: "Options" }), trade({ portfolio: "main" })];
    expect(tradesForPortfolio(trades, "MAIN")).toHaveLength(2);
    expect(tradesForPortfolio(trades, null)).toHaveLength(3);
    expect(sourcePortfolios(trades)).toEqual([
      { name: "Main", trades: 2 },
      { name: "Options", trades: 1 },
    ]);
  });
});
