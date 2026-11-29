/**
 * Publication track records (the Track Record home and publication pages). One trade shape that every source
 * (a Google Sheet tab or the shared Airtable) is read into, plus the small value parsers both use.
 * Pure: no database, no network.
 */

export type RecordTrade = {
  sourceKey: string;
  tab: string;
  row: number;
  portfolio: string;
  editor: string | null;
  name: string;
  symbol: string;
  underlying: string;
  assetType: "STOCK" | "OPTION" | "OTHER";
  side: "LONG" | "SHORT";
  status: "OPEN" | "CLOSED";
  /** YYYY-MM-DD */
  openDate: string;
  closeDate: string | null;
  entryPrice: number | null;
  exitPrice: number | null;
  /** Fraction: 0.25 = +25%. */
  returnPct: number | null;
  weight: number;
  premiumCapture: number | null;
  holdDays: number | null;
  airtableId: string | null;
};

export type RecordIssue = { tab: string; row: number; symbol: string; reason: string };
export type ReadResult = { trades: RecordTrade[]; issues: RecordIssue[] };

/** A number from a cell: 12, "12", "$1,234.50", "(5.2)" → -5.2. Blank, "-" or text → null. */
export function cellNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;
  let text = value.trim();
  if (!text || text === "-" || text === "—") return null;
  let negative = false;
  if (/^\(.*\)$/.test(text)) {
    negative = true;
    text = text.slice(1, -1);
  }
  text = text.replace(/[$,\s%]/g, "").replace(/^\+/, "");
  if (text.startsWith("-") || text.startsWith("−")) {
    negative = !negative;
    text = text.slice(1);
  }
  if (!/^\d*\.?\d+$/.test(text)) return null;
  const n = Number(text);
  return negative ? -n : n;
}

/**
 * A return as a fraction. Percent text ("25%", "-3.5%") is divided by 100. A plain number is taken as a fraction,
 * which is what a percent-formatted cell holds when read unformatted (25% → 0.25).
 */
export function cellReturn(value: unknown): number | null {
  if (typeof value === "string" && value.includes("%")) {
    const n = cellNumber(value);
    return n === null ? null : n / 100;
  }
  return cellNumber(value);
}

const SERIAL_EPOCH = Date.UTC(1899, 11, 30);

/** A date as YYYY-MM-DD: a spreadsheet serial number, "2026-10-23", "10/23/2026", "10/23/26", "Oct 23, 2026". */
export function cellDate(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value) && value > 20000 && value < 80000) {
    return new Date(SERIAL_EPOCH + Math.floor(value) * 86_400_000).toISOString().slice(0, 10);
  }
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString().slice(0, 10);
  if (typeof value !== "string") return null;
  const text = value.trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (m) return valid(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})\b/.exec(text);
  if (m) {
    const year = m[3]!.length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    return valid(year, Number(m[1]), Number(m[2]));
  }
  if (/[a-z]/i.test(text)) {
    const parsed = Date.parse(`${text} UTC`);
    if (!Number.isNaN(parsed)) return new Date(parsed).toISOString().slice(0, 10);
  }
  return null;
}

function valid(y: number, mo: number, d: number): string | null {
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || y < 1950 || y > 2100) return null;
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCMonth() !== mo - 1) return null;
  return date.toISOString().slice(0, 10);
}

export function cellText(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return value.map(cellText).filter(Boolean).join(", ");
  if (typeof value === "object") {
    const v = value as Record<string, unknown>;
    return cellText(v.name ?? v.text ?? v.value ?? "");
  }
  return "";
}

export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
}

/** An OCC option symbol (with or without "O:"), e.g. AAPL261023C00347500. */
export function parseOcc(symbol: string): { underlying: string; expiry: string; right: "Call" | "Put"; strike: number } | null {
  const m = /^([A-Z]{1,6})(\d{2})(\d{2})(\d{2})([CP])(\d{4,8})$/.exec(symbol.trim().toUpperCase().replace(/^O:/, ""));
  if (!m) return null;
  const month = Number(m[3]);
  const day = Number(m[4]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { underlying: m[1]!, expiry: `20${m[2]}-${m[3]}-${m[4]}`, right: m[5] === "C" ? "Call" : "Put", strike: Number(m[6]) / 1000 };
}

/** What a reader sees for a symbol: "AAPL $347.50 Call · exp 10/23/26", or the ticker. */
export function describeSymbol(symbol: string): { name: string; underlying: string; assetType: RecordTrade["assetType"] } {
  const occ = parseOcc(symbol);
  if (!occ) return { name: symbol, underlying: symbol.split(/[\s,/]/)[0] ?? symbol, assetType: "STOCK" };
  const strike = Number.isInteger(occ.strike) ? String(occ.strike) : occ.strike.toFixed(2);
  const [y, m, d] = occ.expiry.split("-");
  return { name: `${occ.underlying} $${strike} ${occ.right} · exp ${Number(m)}/${Number(d)}/${y!.slice(2)}`, underlying: occ.underlying, assetType: "OPTION" };
}

/** Return from prices: long = exit/entry − 1, short = 1 − exit/entry. */
export function priceReturn(entry: number | null, exit: number | null, side: "LONG" | "SHORT"): number | null {
  if (entry == null || exit == null || entry <= 0) return null;
  return side === "SHORT" ? 1 - exit / entry : exit / entry - 1;
}

/** Stable key for a trade: the same source row gives the same key on every sync. */
export function tradeKey(parts: readonly (string | number | null)[], seen: Map<string, number>): string {
  const base = parts.map((p) => (p == null ? "" : String(p))).join("|");
  const n = (seen.get(base) ?? 0) + 1;
  seen.set(base, n);
  return `${base}|${n}`;
}
