/**
 * Reporting → Sales: the columns we read from the Agora sales sheets, matching them to headers, and turning
 * sheet cells into rows. Pure (no database, no network), so it is tested directly.
 */
import { createHash } from "node:crypto";

export const SALES_FIELDS = [
  { key: "saleDate", label: "Sale date", synonyms: ["date", "saledate", "orderdate", "day", "transactiondate", "daytransactiondate", "batchdate"] },
  { key: "affiliate", label: "Affiliate", synonyms: ["affiliate", "affiliatename", "publisher"] },
  { key: "itemCode", label: "Item code", synonyms: ["itemcode", "pubcode", "productcode", "itemid"] },
  { key: "itemName", label: "Item (pub name)", synonyms: ["item", "itemname", "itemdescription", "product", "productname", "publication"] },
  { key: "creativeCode", label: "Creative code", synonyms: ["creativecode", "creative", "promocode", "effortcode"] },
  { key: "channelType", label: "Channel type", synonyms: ["channeltype"] },
  { key: "channel", label: "Channel", synonyms: ["channel", "channelname"] },
  { key: "vendor", label: "Vendor", synonyms: ["vendor", "vendorname"] },
  { key: "channelCategory", label: "Channel category", synonyms: ["channelcategory"] },
  { key: "pubType", label: "Pub type", synonyms: ["pubtype", "publicationtype"] },
  { key: "mailDate", label: "Monthly mail date", synonyms: ["monthpromomaildate", "monthlymaildate", "promomaildate", "maildate", "mailingdate"] },
  { key: "irisPage1", label: "IRIS Page 1", synonyms: ["irispage1", "irispage", "page1"] },
  { key: "irisLink", label: "IRIS link", synonyms: ["irislink", "irispromotionlink", "irisurl"] },
  { key: "orders", label: "Orders", synonyms: ["orders", "order", "ordercount", "numberoforders", "noorders", "units"] },
  { key: "revenue", label: "Batch revenue (USD)", synonyms: ["sales", "batchrevenue", "revenue", "grosssales", "netsales", "amount", "salesusd"] },
  { key: "currency", label: "Currency", synonyms: ["currency", "currencycode"] },
] as const;

export type SalesField = (typeof SALES_FIELDS)[number]["key"];
export type SalesMapping = Partial<Record<SalesField, string>>;

const TEXT_FIELDS = ["affiliate", "itemCode", "itemName", "creativeCode", "channelType", "channel", "vendor", "channelCategory", "pubType", "irisPage1", "irisLink"] as const;
type TextField = (typeof TEXT_FIELDS)[number];

/** mailDate: the Monthly mail date (when the promo code was created), YYYY-MM-DD or null. */
export type SalesRow = Record<TextField, string> & { saleDate: string; mailDate: string | null; orders: number; revenueCents: number; currency: string; extra: Record<string, string> | null };

/** "#Sales" → "sales", "IRIS Page 1" → "irispage1". */
export function headerKey(header: string): string {
  return header.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** Match each field to a header by name. A header is used once; earlier fields win. */
export function guessMapping(headers: string[]): SalesMapping {
  const mapping: SalesMapping = {};
  const used = new Set<string>();
  for (const field of SALES_FIELDS) {
    for (const synonym of field.synonyms) {
      const header = headers.find((h) => h.trim() && !used.has(h) && headerKey(h) === synonym);
      if (header) {
        mapping[field.key] = header;
        used.add(header);
        break;
      }
    }
  }
  return mapping;
}

/** Only fields we know and headers that exist in the sheet. */
export function cleanMapping(value: unknown, headers: string[]): SalesMapping {
  const out: SalesMapping = {};
  if (!value || typeof value !== "object") return out;
  for (const field of SALES_FIELDS) {
    const header = (value as Record<string, unknown>)[field.key];
    if (typeof header === "string" && headers.includes(header)) out[field.key] = header;
  }
  return out;
}

/** The saved mapping, with columns matched by name for any field it leaves out. */
export function effectiveMapping(saved: unknown, headers: string[]): SalesMapping {
  const kept = cleanMapping(saved, headers);
  const taken = new Set(Object.values(kept));
  const guessed = guessMapping(headers.filter((h) => !taken.has(h)));
  const explicit = saved && typeof saved === "object" ? (saved as Record<string, unknown>) : {};
  // A field saved as "" was set to "(not in sheet)" on purpose: do not guess it back.
  const out: SalesMapping = { ...kept };
  for (const [key, header] of Object.entries(guessed) as [SalesField, string][]) if (!(key in out) && explicit[key] !== "") out[key] = header;
  return out;
}

export function missingRequired(mapping: SalesMapping): string[] {
  const required: SalesField[] = ["creativeCode", "orders", "revenue"];
  return required.filter((key) => !mapping[key]).map((key) => SALES_FIELDS.find((f) => f.key === key)!.label);
}

/** "$1,234.50" → 123450 cents. "(12.00)" → -1200. Numbers come through as numbers. Null when unreadable. */
export function parseMoneyCents(value: unknown): number | null {
  if (value == null || value === "") return 0;
  if (typeof value === "number") return Number.isFinite(value) ? Math.round(value * 100) : null;
  let text = String(value).trim();
  if (!text || text === "-" || text === "—") return 0;
  const negative = /^\(.*\)$/.test(text) || text.replace(/[$\s]|USD/gi, "").startsWith("-");
  text = text.replace(/[()$,\s]|USD|US/gi, "").replace(/^-/, "");
  if (!/^\d*\.?\d+$/.test(text)) return null;
  const cents = Math.round(Number(text) * 100);
  return negative ? -cents : cents;
}

export function parseCount(value: unknown): number | null {
  if (value == null || value === "") return 0;
  if (typeof value === "number") return Number.isFinite(value) ? Math.round(value) : null;
  const text = String(value).replace(/[,\s]/g, "");
  if (!text || text === "-") return 0;
  if (!/^-?\d+(\.\d+)?$/.test(text)) return null;
  return Math.round(Number(text));
}

const pad = (n: number) => String(n).padStart(2, "0");

/** A sale date as YYYY-MM-DD: a Sheets serial number, 2026-11-28, 11/28/2026, 11/28/26 or "Nov 28, 2026". */
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/**
 * The mail date: Agora's sheets give the month the promo code was created ("Dec 2021", "December 2021", "2021-12"),
 * saved as the 1st of that month. A full date is kept as it is.
 */
export function parseMailDate(value: unknown): string | null {
  if (typeof value === "string") {
    const text = value.trim();
    const named = /^([A-Za-z]{3,9})\.?,?\s+(\d{4})$/.exec(text);
    if (named) {
      const month = MONTHS.indexOf(named[1]!.slice(0, 3).toLowerCase());
      return month < 0 ? null : `${named[2]}-${pad(month + 1)}-01`;
    }
    const yearMonth = /^(\d{4})-(\d{1,2})$/.exec(text);
    const monthYear = /^(\d{1,2})\/(\d{4})$/.exec(text);
    if (yearMonth || monthYear) {
      const y = Number(yearMonth ? yearMonth[1] : monthYear![2]);
      const m = Number(yearMonth ? yearMonth[2] : monthYear![1]);
      return m >= 1 && m <= 12 ? `${y}-${pad(m)}-01` : null;
    }
  }
  return parseSaleDate(value);
}

export function parseSaleDate(value: unknown): string | null {
  if (value == null || value === "") return null;
  if (typeof value === "number") {
    if (value < 20000 || value > 80000) return null;
    const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(value) * 86_400_000);
    return d.toISOString().slice(0, 10);
  }
  const text = String(value).trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(text);
  if (m) return valid(+m[1]!, +m[2]!, +m[3]!);
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/.exec(text);
  if (m) return valid(m[3]!.length === 2 ? 2000 + +m[3]! : +m[3]!, +m[1]!, +m[2]!);
  if (/^\d{5}(\.\d+)?$/.test(text)) return parseSaleDate(Number(text));
  // Written-out dates only ("Nov 28, 2026"): a month name and a 4-digit year, so junk like "1" is rejected.
  if (!/[a-z]{3}/i.test(text) || !/\b\d{4}\b/.test(text)) return null;
  const parsed = new Date(`${text} 12:00 UTC`);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString().slice(0, 10);
}

function valid(y: number, m: number, d: number): string | null {
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

/** Today's date in New York as YYYY-MM-DD, moved by `days`. */
export function nyDate(now: Date, days = 0): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const [y, m, d] = parts.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

export function cellText(value: unknown): string {
  if (value == null) return "";
  return String(value).replace(/\s+/g, " ").trim().slice(0, 500);
}

export type NormalizeResult = {
  rows: SalesRow[];
  /** Rows dropped because a number or date could not be read. */
  rejected: number;
  /** Rows with a currency other than USD (kept, flagged). */
  nonUsd: number;
};

/**
 * Sheet cells (header row first) → sales rows. Blank and "Total" rows are skipped. Without a date column every
 * row gets `fallbackDate` (the daily sheet holds yesterday only).
 */
export function normalizeSheet(values: unknown[][], mapping: SalesMapping, fallbackDate: string | null, headerRow?: string[]): NormalizeResult {
  const headers = (headerRow ?? (values[0] ?? []).map(cellText)).map(cellText);
  const body = headerRow ? values : values.slice(1);
  const index: Partial<Record<SalesField, number>> = {};
  for (const field of SALES_FIELDS) {
    const header = mapping[field.key];
    const i = header ? headers.indexOf(header) : -1;
    if (i >= 0) index[field.key] = i;
  }
  const mappedColumns = new Set(Object.values(index));
  const out: NormalizeResult = { rows: [], rejected: 0, nonUsd: 0 };
  for (const cells of body) {
    if (!Array.isArray(cells) || cells.every((c) => cellText(c) === "")) continue;
    const get = (key: SalesField) => (index[key] == null ? undefined : cells[index[key]!]);
    const text = Object.fromEntries(TEXT_FIELDS.map((key) => [key, cellText(get(key))])) as Record<TextField, string>;
    if (TEXT_FIELDS.some((key) => /^(grand\s*)?totals?:?$/i.test(text[key]))) continue;
    const orders = parseCount(get("orders"));
    const revenueCents = parseMoneyCents(get("revenue"));
    const saleDate = index.saleDate == null ? fallbackDate : parseSaleDate(get("saleDate"));
    if (orders == null || revenueCents == null || !saleDate) {
      out.rejected++;
      continue;
    }
    const currency = (cellText(get("currency")) || "USD").toUpperCase();
    if (currency !== "USD") out.nonUsd++;
    let extra: Record<string, string> | null = null;
    headers.forEach((header, i) => {
      if (!header || mappedColumns.has(i)) return;
      const value = cellText(cells[i]);
      if (value) (extra ??= {})[header] = value;
    });
    // An unreadable mail date is left empty; it does not reject the sale.
    const mailDate = index.mailDate == null ? null : parseMailDate(get("mailDate"));
    out.rows.push({ ...text, saleDate, mailDate, orders, revenueCents, currency, extra });
  }
  return out;
}

export function contentHash(values: unknown): string {
  return createHash("sha256").update(JSON.stringify(values)).digest("hex");
}

export { aovCents, formatUsd, pubLabel } from "./format";
