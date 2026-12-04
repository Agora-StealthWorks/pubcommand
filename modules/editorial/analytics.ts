/**
 * Send-stat rollups by week, month or quarter.
 *
 * Every rate is re-derived as a weighted ratio of sums (total opens ÷ total
 * mailed), so a big send outweighs a small one. Stored per-send percentages are
 * never averaged. The sends are the Reporting app's mailing sends (mailing_sends) of the brand's publications.
 */
import { addDays, weekday } from "./dates";

export type Grain = "week" | "month" | "quarter";
export const GRAINS: Grain[] = ["week", "month", "quarter"];

/** Sends' counts for one day and publication (summed in SQL), summed again into buckets. Revenue in dollars. */
export type SendRow = { day: string; pub: string; sends: number; mailed: number; opens: number; clicks: number; revenue: number };

/** The bucket a day falls in: Monday-start week, "YYYY-MM", or "YYYY-Qn". */
export function bucketOf(day: string, grain: Grain): string {
  if (grain === "month") return day.slice(0, 7);
  if (grain === "quarter") return `${day.slice(0, 4)}-Q${Math.floor((Number(day.slice(5, 7)) - 1) / 3) + 1}`;
  return addDays(day, -((weekday(day) + 6) % 7));
}

export function bucketLabel(bucket: string, grain: Grain): string {
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  if (grain === "quarter") return bucket.replace("-", " ");
  if (grain === "month") return `${months[Number(bucket.slice(5, 7)) - 1]} '${bucket.slice(2, 4)}`;
  return `${months[Number(bucket.slice(5, 7)) - 1]} ${Number(bucket.slice(8, 10))}`;
}

export type Rollup = {
  bucket: string;
  sends: number;
  mailed: number;
  opens: number;
  clicks: number;
  revenue: number;
  openRate: number | null;
  clickRate: number | null;
  clickToOpen: number | null;
  revenuePerThousand: number | null;
};

export const STATS = [
  { key: "openRate", label: "Open rate", unit: "pct" },
  { key: "clickRate", label: "Click rate", unit: "pct" },
  { key: "clickToOpen", label: "Click-to-open", unit: "pct" },
  { key: "revenuePerThousand", label: "Revenue per 1,000 mailed", unit: "usd" },
  { key: "revenue", label: "Revenue", unit: "usd" },
  { key: "mailed", label: "Mailed", unit: "count" },
  { key: "sends", label: "Sends", unit: "count" },
] as const;
export type StatKey = (typeof STATS)[number]["key"];

function finish(bucket: string, t: Omit<Rollup, "bucket" | "openRate" | "clickRate" | "clickToOpen" | "revenuePerThousand">): Rollup {
  const ratio = (a: number, b: number) => (b > 0 ? a / b : null);
  return {
    bucket,
    ...t,
    openRate: ratio(t.opens, t.mailed),
    clickRate: ratio(t.clicks, t.mailed),
    clickToOpen: ratio(t.clicks, t.opens),
    revenuePerThousand: t.mailed > 0 ? (t.revenue / t.mailed) * 1000 : null,
  };
}

/** Sum rows into buckets (sorted oldest first) and derive weighted rates. */
export function rollup(rows: SendRow[], grain: Grain, pubs: string[] = []): Rollup[] {
  const wanted = new Set(pubs);
  const sums = new Map<string, Omit<Rollup, "bucket" | "openRate" | "clickRate" | "clickToOpen" | "revenuePerThousand">>();
  for (const row of rows) {
    if (wanted.size && !wanted.has(row.pub)) continue;
    const key = bucketOf(row.day, grain);
    const t = sums.get(key) ?? { sends: 0, mailed: 0, opens: 0, clicks: 0, revenue: 0 };
    t.sends += row.sends;
    t.mailed += row.mailed;
    t.opens += row.opens;
    t.clicks += row.clicks;
    t.revenue += row.revenue;
    sums.set(key, t);
  }
  return [...sums.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([bucket, t]) => finish(bucket, t));
}

/** Keep the last `n` buckets (0 = all). */
export function lastPeriods<T>(list: T[], n: number): T[] {
  return n > 0 ? list.slice(-n) : list;
}

/** Whole-range totals with weighted rates. */
export function totals(rows: SendRow[], pubs: string[] = []): Rollup {
  const all = rollup(rows.map((r) => ({ ...r, day: "2000-01-01" })), "month", pubs)[0];
  return all ? { ...all, bucket: "all" } : finish("all", { sends: 0, mailed: 0, opens: 0, clicks: 0, revenue: 0 });
}

/**
 * Round tick values for an axis. With `fromZero` the axis starts at 0;
 * otherwise it zooms to the data but never goes below 0.
 */
export function niceTicks(values: number[], fromZero: boolean, count = 4): number[] {
  const finite = values.filter(Number.isFinite);
  if (!finite.length) return [0, 1];
  let min = fromZero ? 0 : Math.min(...finite);
  let max = Math.max(...finite);
  if (max === min) {
    max = max === 0 ? 1 : max * 1.1;
    min = fromZero ? 0 : Math.max(0, min * 0.9);
  }
  const raw = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
  const start = Math.max(0, Math.floor(min / step) * step);
  const ticks: number[] = [];
  for (let v = start; v <= max + step * 0.999; v += step) ticks.push(Number(v.toPrecision(12)));
  if (ticks.length < 2) ticks.push(start + step);
  return ticks;
}

/**
 * The Calendar's one number format: rates with one decimal (24.8%), money in whole dollars with thousands
 * separators ($1,235), counts with separators. `digits` overrides the decimals (chart axis ticks only).
 */
export function formatStat(value: number | null, unit: "pct" | "usd" | "count", digits?: number): string {
  if (value == null || !Number.isFinite(value)) return "—";
  if (unit === "pct") return `${(value * 100).toFixed(digits ?? 1)}%`;
  if (unit === "usd") return `$${value.toLocaleString("en-US", { minimumFractionDigits: digits ?? 0, maximumFractionDigits: digits ?? 0 })}`;
  return Math.round(value).toLocaleString("en-US");
}

/** Decimals an axis needs so neighbouring ticks never print the same label (at least the usual format's). */
export function tickDigits(ticks: number[], unit: "pct" | "usd" | "count"): number | undefined {
  if (unit === "count" || ticks.length < 2) return undefined;
  const step = Math.abs(ticks[1]! - ticks[0]!) * (unit === "pct" ? 100 : 1);
  if (!step) return undefined;
  const decimals = (Number(step.toPrecision(6)).toString().split(".")[1] ?? "").length;
  return Math.max(unit === "pct" ? 1 : 0, Math.min(decimals, 4));
}
