/**
 * Reads the JSON of Joe's Sandlot endpoints (the format our board and totals follow) defensively: missing or wrong
 * fields become zeros and blanks, never an error that blanks the page.
 */
import { emptyHours, type LiveBoard, type PromoRow, type RankedRow } from "./types";

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
const num = (v: unknown): number => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v.replace(/[$,\s]/g, "")) : NaN;
  return Number.isFinite(n) ? n : 0;
};
const str = (v: unknown): string => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

export function parseHours(v: unknown): number[] {
  const hours = emptyHours();
  list(v).slice(0, 24).forEach((value, i) => (hours[i] = num(value)));
  return hours;
}

function ranked(v: unknown): RankedRow[] {
  return list(v)
    .map((row) => obj(row))
    .map((row) => ({ name: str(row.name) || "—", orders: Math.round(num(row.orders)), revenue: num(row.revenue) }));
}

/** The promo link name is the last path segment of its URL (Joe's page shows it that way). */
export function linkNameFromUrl(url: string): string {
  if (!url) return "";
  try {
    const parts = new URL(url).pathname.split("/").filter(Boolean);
    return decodeURIComponent(parts[parts.length - 1] ?? "");
  } catch {
    return "";
  }
}

function promos(v: unknown): PromoRow[] {
  return list(v).map((value) => {
    const row = obj(value);
    const url = str(row.url);
    return {
      campaign: str(row.campaign),
      code: str(row.code),
      linkName: str(row.link) || linkNameFromUrl(url),
      url: /^https?:\/\//i.test(url) ? url : "",
      source: str(row.source),
      method: str(row.method),
      orders: Math.round(num(row.orders)),
      revenue: num(row.revenue),
    };
  });
}

/** A board endpoint (like /oxford/api/data): { revenue, orders, hours, publications, offers, promos, checked_at }. */
export function parseBoard(json: unknown, now = new Date()): LiveBoard {
  const o = obj(json);
  return {
    revenue: num(o.revenue),
    orders: Math.round(num(o.orders)),
    hours: parseHours(o.hours ?? o.by_hour),
    publications: ranked(o.publications),
    offers: ranked(o.offers),
    promos: promos(o.promos),
    checkedAt: str(o.checked_at) || now.toISOString(),
  };
}

export type ParsedGroup = { key: string; name: string; ok: boolean; orders: number; revenue: number; note: string };

/** A totals endpoint (like /agora/api/totals): { groups: [{ key, name, ok, orders, revenue, note }], by_hour, checked_at }. */
export function parseTotals(json: unknown, now = new Date()): { groups: ParsedGroup[]; hours: number[]; checkedAt: string } {
  const o = obj(json);
  return {
    groups: list(o.groups).map((value) => {
      const g = obj(value);
      return { key: str(g.key), name: str(g.name), ok: g.ok !== false, orders: Math.round(num(g.orders)), revenue: num(g.revenue), note: str(g.note) };
    }),
    hours: parseHours(o.by_hour ?? o.hours),
    checkedAt: str(o.checked_at) || now.toISOString(),
  };
}
