/**
 * Live portfolios (Portfolio Manager). A Live portfolio follows a publication's Track Record source (the shared
 * Airtable or its Google Sheet): every source trade becomes a position, so gains, stats, public links and widgets
 * work exactly as in a Private portfolio. Pure: trades and the portfolio's positions in, a plan of writes out.
 *
 * Rules:
 * - A position remembers its trade by `sourceKey`. Unchanged trades are left alone; changed ones are updated.
 * - A position a person changed in PubCommand (`editedAt` set) is never overwritten by the sync.
 * - A position a person deleted stays deleted: its trade is not brought back.
 * - A trade that left the source removes its position (for good, so it can come back if the trade returns), unless
 *   a person changed that position.
 * - When a trade's key changes (a Google Sheet key holds the close date and return), its position is found again by
 *   symbol, open date and side and keeps its id, edits and history.
 * - Positions added in PubCommand (no `sourceKey`) are never touched.
 * - A trade that cannot become a position (no entry price on an open trade, no price or return on a closed one)
 *   is listed in `skipped`, never guessed at.
 */
import { occSymbol } from "./gain";
import { parseOcc } from "./record-trade";

export type LiveTrade = {
  sourceKey: string;
  portfolio: string;
  editor: string | null;
  name: string;
  symbol: string;
  underlying: string;
  assetType: string;
  side: string;
  status: string;
  openDate: Date;
  closeDate: Date | null;
  entryPrice: number | null;
  exitPrice: number | null;
  /** Fraction (0.25 = +25%). */
  returnPct: number | null;
  weight: number;
};

/** The position fields a source trade sets. */
export type LivePositionData = {
  symbol: string;
  name: string;
  assetType: "STOCK" | "OPTION" | "OTHER";
  direction: "LONG" | "SHORT";
  optionRight: "CALL" | "PUT" | null;
  strike: number | null;
  expiry: Date | null;
  priceSymbol: string | null;
  entryDate: Date;
  entryPrice: number;
  exitDate: Date | null;
  exitPrice: number | null;
  status: "OPEN" | "CLOSED";
  weight: number;
  notes: string;
  editorId: string | null;
};

export type LiveExisting = { id: string; sourceKey: string | null; editedAt: Date | null; deletedAt: Date | null } & Partial<LivePositionData>;

export type LivePlan = {
  create: (LivePositionData & { sourceKey: string })[];
  update: { id: string; data: Partial<LivePositionData> }[];
  /** Positions the sync takes away (their trade left the source). Nobody changed them, so they are deleted for good. */
  remove: string[];
  /** Positions found again by symbol, open date and side after their trade's key changed: store the new key. */
  rekey: { id: string; sourceKey: string }[];
  skipped: { sourceKey: string; symbol: string; reason: string }[];
  /** Source positions a person changed, left as they are. */
  keptEdited: number;
};

/** Base price used when the source gives only a return: the gain is then exactly the source's return. */
const RETURN_BASE = 100;
export const RETURN_ONLY_NOTE = "Prices are not in the source: the gain is the source's own return.";

const TICKER = /^[A-Z][A-Z0-9.\-]{0,9}$/;

function positive(value: number | null): value is number {
  return value != null && Number.isFinite(value) && value > 0;
}

function exitFromReturn(entry: number, returnPct: number, direction: "LONG" | "SHORT"): number {
  const exit = direction === "SHORT" ? entry * (1 - returnPct) : entry * (1 + returnPct);
  return Math.round(exit * 1e6) / 1e6;
}

/** One trade as position fields, or the reason it cannot be one. */
export function livePositionFromTrade(trade: LiveTrade, editorId: string | null): { ok: true; data: LivePositionData } | { ok: false; reason: string } {
  const direction = trade.side === "SHORT" ? "SHORT" : "LONG";
  const closed = trade.status === "CLOSED";
  const occ = parseOcc(trade.symbol);
  const underlying = (trade.underlying || trade.symbol).trim().toUpperCase();
  let instrument: Pick<LivePositionData, "symbol" | "name" | "assetType" | "optionRight" | "strike" | "expiry" | "priceSymbol">;
  if (occ) {
    const expiry = new Date(`${occ.expiry}T00:00:00Z`);
    const right = occ.right === "Call" ? "CALL" : "PUT";
    instrument = {
      symbol: occ.underlying,
      name: trade.name || trade.symbol,
      assetType: "OPTION",
      optionRight: right,
      strike: occ.strike,
      expiry,
      priceSymbol: occSymbol({ underlying: occ.underlying, expiry, right, strike: occ.strike }),
    };
  } else {
    const option = trade.assetType === "OPTION";
    const stock = trade.assetType === "STOCK" && TICKER.test(underlying);
    instrument = {
      symbol: (underlying || trade.symbol).slice(0, 40),
      name: trade.name && trade.name !== underlying ? trade.name : "",
      assetType: option ? "OPTION" : stock ? "STOCK" : "OTHER",
      optionRight: null,
      strike: null,
      expiry: null,
      priceSymbol: stock ? underlying : null,
    };
  }

  let entryPrice = trade.entryPrice;
  let exitPrice = closed ? trade.exitPrice : null;
  let notes = "";
  if (closed && !positive(exitPrice) && trade.returnPct != null && Number.isFinite(trade.returnPct)) {
    if (!positive(entryPrice)) {
      entryPrice = RETURN_BASE;
      notes = RETURN_ONLY_NOTE;
      // A made-up basis cannot be priced against the market.
      instrument = { ...instrument, priceSymbol: null };
    }
    exitPrice = exitFromReturn(entryPrice, trade.returnPct, direction);
  }
  if (!positive(entryPrice)) return { ok: false, reason: closed ? "No entry price or return in the source." : "No entry price in the source." };
  if (closed && !positive(exitPrice)) return { ok: false, reason: "Closed in the source without an exit price or return." };

  return {
    ok: true,
    data: {
      ...instrument,
      direction,
      entryDate: trade.openDate,
      entryPrice,
      exitDate: closed ? (trade.closeDate ?? trade.openDate) : null,
      exitPrice: closed ? exitPrice : null,
      status: closed ? "CLOSED" : "OPEN",
      weight: trade.weight > 0 ? trade.weight : 1,
      notes,
      editorId,
    },
  };
}

function same(a: unknown, b: unknown): boolean {
  if (a instanceof Date || b instanceof Date) return a instanceof Date && b instanceof Date && a.getTime() === b.getTime();
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) < 1e-9;
  return (a ?? null) === (b ?? null);
}

/** Only the fields that differ. */
export function changedFields(existing: Partial<LivePositionData>, next: LivePositionData): Partial<LivePositionData> {
  const out: Partial<LivePositionData> = {};
  for (const key of Object.keys(next) as (keyof LivePositionData)[]) {
    if (!same(existing[key], next[key])) (out as Record<string, unknown>)[key] = next[key];
  }
  return out;
}

/** Trades of the followed source portfolio (all of them when none is picked). */
export function tradesForPortfolio<T extends Pick<LiveTrade, "portfolio">>(trades: readonly T[], sourcePortfolio: string | null): T[] {
  const wanted = sourcePortfolio?.trim().toLowerCase();
  return wanted ? trades.filter((t) => t.portfolio.trim().toLowerCase() === wanted) : [...trades];
}

/** What a sync of one Live portfolio writes. */
export function planLiveSync(trades: readonly LiveTrade[], existing: readonly LiveExisting[], editorIdFor: (name: string | null) => string | null): LivePlan {
  const plan: LivePlan = { create: [], update: [], remove: [], rekey: [], skipped: [], keptEdited: 0 };
  const unique = [...new Map(trades.map((t) => [t.sourceKey, t])).values()];
  const tradeKeys = new Set(unique.map((t) => t.sourceKey));
  const byKey = new Map<string, LiveExisting>();
  for (const position of existing) if (position.sourceKey) byKey.set(position.sourceKey, position);
  // Positions whose trade key is gone. A Google Sheet key changes when a trade closes or its return moves, so these
  // are matched again by the trade itself (symbol, open date, side) before anything is removed.
  const orphans = new Map<string, LiveExisting[]>();
  for (const position of existing) {
    if (!position.sourceKey || tradeKeys.has(position.sourceKey)) continue;
    const id = positionIdentity(position);
    if (id) orphans.set(id, [...(orphans.get(id) ?? []), position]);
  }
  const matched = new Set<string>();
  for (const trade of unique) {
    let position = byKey.get(trade.sourceKey);
    if (!position) {
      const candidates = orphans.get(tradeIdentity(trade))?.filter((p) => !matched.has(p.id));
      if (candidates?.length) {
        position = candidates[0]!;
        plan.rekey.push({ id: position.id, sourceKey: trade.sourceKey });
      }
    }
    if (position) matched.add(position.id);
    if (position?.deletedAt) continue;
    if (position?.editedAt) {
      plan.keptEdited += 1;
      continue;
    }
    const built = livePositionFromTrade(trade, editorIdFor(trade.editor));
    if (!built.ok) {
      plan.skipped.push({ sourceKey: trade.sourceKey, symbol: trade.symbol, reason: built.reason });
      if (position) plan.remove.push(position.id);
      continue;
    }
    if (!position) {
      plan.create.push({ ...built.data, sourceKey: trade.sourceKey });
      continue;
    }
    const data = changedFields(position, built.data);
    if (Object.keys(data).length) plan.update.push({ id: position.id, data });
  }
  for (const position of existing) {
    if (!position.sourceKey || position.deletedAt || matched.has(position.id)) continue;
    if (position.editedAt) plan.keptEdited += 1;
    else plan.remove.push(position.id);
  }
  return plan;
}

/** A source trade as "UNDERLYING|open date|side", to find its position again when the trade's key changed. */
export function tradeIdentity(trade: Pick<LiveTrade, "underlying" | "symbol" | "openDate" | "side">): string {
  const occ = parseOcc(trade.symbol);
  const symbol = (occ?.underlying ?? (trade.underlying || trade.symbol)).trim().toUpperCase();
  return `${symbol}|${trade.openDate.toISOString().slice(0, 10)}|${trade.side === "SHORT" ? "SHORT" : "LONG"}`;
}

function positionIdentity(position: Partial<LivePositionData>): string | null {
  if (!position.symbol || !position.entryDate) return null;
  return `${position.symbol.trim().toUpperCase()}|${position.entryDate.toISOString().slice(0, 10)}|${position.direction === "SHORT" ? "SHORT" : "LONG"}`;
}

/** Source portfolio names in trades (case-insensitive, first spelling wins), most trades first. */
export function sourcePortfolios(trades: readonly (Pick<LiveTrade, "portfolio"> & { count?: number })[]): { name: string; trades: number }[] {
  const counts = new Map<string, { name: string; trades: number }>();
  for (const t of trades) {
    const name = t.portfolio.trim();
    if (!name) continue;
    const entry = counts.get(name.toLowerCase()) ?? { name, trades: 0 };
    entry.trades += t.count ?? 1;
    counts.set(name.toLowerCase(), entry);
  }
  return [...counts.values()].sort((a, b) => b.trades - a.trades || a.name.localeCompare(b.name));
}
