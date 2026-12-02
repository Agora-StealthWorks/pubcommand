/**
 * Keen order stream → a live board. Keen keeps a copy of each organization's Iterable orders; one read key per
 * project. The property names differ per project, so they live on the source's settings (Keen fields) with the
 * defaults below. Every query covers "today" in Eastern time.
 */
import { linkNameFromUrl } from "./parse";
import { emptyHours, type LiveBoard, type PromoRow, type RankedRow } from "./types";

export type KeenFields = {
  collection: string;
  revenue: string;
  publication: string;
  offer: string;
  code: string;
  campaign: string;
  url: string;
  source: string;
  method: string;
};

export const KEEN_FIELD_DEFAULTS: KeenFields = {
  collection: "orders",
  revenue: "revenue",
  publication: "publication",
  offer: "offer",
  code: "promo_code",
  campaign: "campaign",
  url: "promo_url",
  source: "source",
  method: "method",
};

export function keenFields(settings: unknown): KeenFields {
  const saved = settings && typeof settings === "object" ? (settings as Record<string, unknown>) : {};
  const out = { ...KEEN_FIELD_DEFAULTS };
  for (const key of Object.keys(out) as (keyof KeenFields)[]) {
    const value = saved[key];
    if (typeof value === "string" && value.trim()) out[key] = value.trim().slice(0, 200);
  }
  return out;
}

export const TIMEZONE = "America/New_York";
const API = "https://api.keen.io/3.0/projects";

type KeenQuery = { analysis: "sum" | "count"; groupBy?: string[]; interval?: "hourly"; target?: string };

async function keen(projectId: string, readKey: string, collection: string, q: KeenQuery, fetchImpl: typeof fetch): Promise<unknown> {
  const params = new URLSearchParams({ event_collection: collection, timeframe: "this_1_days", timezone: TIMEZONE });
  if (q.target) params.set("target_property", q.target);
  if (q.interval) params.set("interval", q.interval);
  if (q.groupBy?.length) params.set("group_by", JSON.stringify(q.groupBy));
  const res = await fetchImpl(`${API}/${encodeURIComponent(projectId)}/queries/${q.analysis}?${params}`, {
    headers: { Authorization: readKey, Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`Keen answered ${res.status}${res.status === 401 || res.status === 403 ? " (check the read key)" : ""}.`);
  const body = (await res.json()) as { result?: unknown };
  return body.result;
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const str = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());

/** The Eastern hour (0–23) of a Keen interval start like "2026-12-02T14:00:00.000-05:00". */
export function easternHour(iso: string): number | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return Number(new Intl.DateTimeFormat("en-US", { timeZone: TIMEZONE, hour: "numeric", hourCycle: "h23" }).format(date));
}

export function hoursFromIntervals(result: unknown): number[] {
  const hours = emptyHours();
  if (!Array.isArray(result)) return hours;
  for (const row of result as { timeframe?: { start?: string }; value?: unknown }[]) {
    const hour = easternHour(row.timeframe?.start ?? "");
    if (hour !== null && hour >= 0 && hour < 24) hours[hour] = (hours[hour] ?? 0) + num(row.value);
  }
  return hours;
}

type GroupRow = Record<string, unknown> & { result?: unknown };

/** Revenue and order counts grouped by one property → ranked rows, biggest revenue first. */
export function rankGroups(revenue: unknown, counts: unknown, prop: string, limit = 10): RankedRow[] {
  const rows = new Map<string, RankedRow>();
  for (const r of (Array.isArray(revenue) ? revenue : []) as GroupRow[]) {
    const name = str(r[prop]) || "—";
    rows.set(name, { name, revenue: num(r.result), orders: rows.get(name)?.orders ?? 0 });
  }
  for (const r of (Array.isArray(counts) ? counts : []) as GroupRow[]) {
    const name = str(r[prop]) || "—";
    const row = rows.get(name) ?? { name, revenue: 0, orders: 0 };
    row.orders = Math.round(num(r.result));
    rows.set(name, row);
  }
  return [...rows.values()].sort((a, b) => b.revenue - a.revenue || b.orders - a.orders).slice(0, limit);
}

export function promoRows(revenue: unknown, counts: unknown, f: KeenFields, limit = 50): PromoRow[] {
  const key = (r: GroupRow) => [f.code, f.campaign, f.url, f.source, f.method].map((p) => str(r[p])).join("\u0001");
  const rows = new Map<string, PromoRow>();
  const make = (r: GroupRow): PromoRow => {
    const url = str(r[f.url]);
    return { campaign: str(r[f.campaign]), code: str(r[f.code]), linkName: linkNameFromUrl(url), url: /^https?:\/\//i.test(url) ? url : "", source: str(r[f.source]), method: str(r[f.method]), orders: 0, revenue: 0 };
  };
  for (const r of (Array.isArray(revenue) ? revenue : []) as GroupRow[]) {
    const row = rows.get(key(r)) ?? make(r);
    row.revenue = num(r.result);
    rows.set(key(r), row);
  }
  for (const r of (Array.isArray(counts) ? counts : []) as GroupRow[]) {
    const row = rows.get(key(r)) ?? make(r);
    row.orders = Math.round(num(r.result));
    rows.set(key(r), row);
  }
  return [...rows.values()].sort((a, b) => b.revenue - a.revenue || b.orders - a.orders).slice(0, limit);
}

/** Today's board from Keen: 9 queries, run together. */
export async function keenBoard(projectId: string, readKey: string, settings: unknown, fetchImpl: typeof fetch = fetch, now = new Date()): Promise<LiveBoard> {
  const f = keenFields(settings);
  const promoProps = [f.code, f.campaign, f.url, f.source, f.method];
  const q = (query: KeenQuery) => keen(projectId, readKey, f.collection, query, fetchImpl);
  const [revenue, orders, hourly, pubRev, pubCount, offerRev, offerCount, promoRev, promoCount] = await Promise.all([
    q({ analysis: "sum", target: f.revenue }),
    q({ analysis: "count" }),
    q({ analysis: "sum", target: f.revenue, interval: "hourly" }),
    q({ analysis: "sum", target: f.revenue, groupBy: [f.publication] }),
    q({ analysis: "count", groupBy: [f.publication] }),
    q({ analysis: "sum", target: f.revenue, groupBy: [f.offer] }),
    q({ analysis: "count", groupBy: [f.offer] }),
    q({ analysis: "sum", target: f.revenue, groupBy: promoProps }),
    q({ analysis: "count", groupBy: promoProps }),
  ]);
  return {
    revenue: num(revenue),
    orders: Math.round(num(orders)),
    hours: hoursFromIntervals(hourly),
    publications: rankGroups(pubRev, pubCount, f.publication),
    offers: rankGroups(offerRev, offerCount, f.offer),
    promos: promoRows(promoRev, promoCount, f),
    checkedAt: now.toISOString(),
  };
}
