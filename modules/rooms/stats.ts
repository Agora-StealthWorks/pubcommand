import { hasFullPlatformAccess, type PlatformRole } from "@pubcommand/core";
import { formatZoned, utcToZonedLocal, zonedDayKey, zonedLocalToUtc } from "../miniblog/time";

/**
 * Live Rooms → a room's Stats tab: the date and time range people pick (presets or their own
 * dates in the organization's time zone), the query sent to Webinar Rooms' report, and the
 * timeline buckets. Pure code: the page reads the URL, this works out the range.
 */

export const STATS_PRESETS = ["live", "today", "yesterday", "7d", "30d", "all", "custom"] as const;
export type StatsPreset = (typeof STATS_PRESETS)[number];

export const STATS_PRESET_LABELS: Record<StatsPreset, string> = {
  live: "Live now",
  today: "Today",
  yesterday: "Yesterday",
  "7d": "Last 7 days",
  "30d": "Last 30 days",
  all: "All time",
  custom: "Custom",
};

export const STATS_BUCKETS = ["auto", "minute", "five", "hour", "day"] as const;
export type StatsBucket = (typeof STATS_BUCKETS)[number];
export type ReportBucket = Exclude<StatsBucket, "auto">;

export const STATS_BUCKET_LABELS: Record<StatsBucket, string> = {
  auto: "Automatic",
  minute: "Each minute",
  five: "Every 5 minutes",
  hour: "Each hour",
  day: "Each day",
};

/** "Live now" looks back this far. */
export const LIVE_WINDOW_MS = 3 * 3_600_000;

export const BUCKET_MS: Record<ReportBucket, number> = { minute: 60_000, five: 300_000, hour: 3_600_000, day: 86_400_000 };

/** The longest timeline we fill with empty buckets; past this only the reported buckets are drawn. */
export const MAX_FILLED_BUCKETS = 400;

export type StatsRangeInput = {
  range?: string | null;
  fromDate?: string | null;
  fromTime?: string | null;
  toDate?: string | null;
  toTime?: string | null;
  bucket?: string | null;
};

export type StatsRange = {
  preset: StatsPreset;
  /** Null = from the start (or from a stats reset). */
  from: Date | null;
  /** Null = up to now. */
  to: Date | null;
  bucket: StatsBucket;
  /** What the custom inputs show (organization time zone). */
  fromDate: string;
  fromTime: string;
  toDate: string;
  toTime: string;
  /** A message when the custom dates could not be used (the page then shows All time). */
  error: string | null;
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{2}:\d{2}$/;

function isPreset(value: string | null | undefined): value is StatsPreset {
  return typeof value === "string" && (STATS_PRESETS as readonly string[]).includes(value);
}

export function isStatsBucket(value: string | null | undefined): value is StatsBucket {
  return typeof value === "string" && (STATS_BUCKETS as readonly string[]).includes(value);
}

/** "2026-12-09" plus n days (calendar arithmetic, no time zone). */
export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** Midnight at the start of a calendar day in the zone, as a UTC instant. */
export function dayStart(day: string, zone: string): Date {
  return zonedLocalToUtc(`${day}T00:00`, zone)!;
}

/**
 * The range from the Stats tab's URL (?range=, ?fromDate=&fromTime=&toDate=&toTime=, ?bucket=).
 * Days follow the organization's time zone. No range = All time.
 */
export function statsRange(input: StatsRangeInput, zone: string, now: number = Date.now()): StatsRange {
  const preset: StatsPreset = isPreset(input.range) ? input.range : "all";
  const bucket: StatsBucket = isStatsBucket(input.bucket) ? input.bucket : "auto";
  const today = zonedDayKey(new Date(now), zone);
  const base = { preset, bucket, error: null as string | null };
  const shown = (from: Date | null, to: Date | null) => {
    const f = from ? utcToZonedLocal(from, zone) : "";
    const t = utcToZonedLocal(to ?? new Date(now), zone);
    return { fromDate: f.slice(0, 10), fromTime: f.slice(11, 16), toDate: t.slice(0, 10), toTime: t.slice(11, 16) };
  };
  const make = (from: Date | null, to: Date | null): StatsRange => ({ ...base, from, to, ...shown(from, to) });

  switch (preset) {
    case "live":
      return make(new Date(now - LIVE_WINDOW_MS), null);
    case "today":
      return make(dayStart(today, zone), null);
    case "yesterday":
      return make(dayStart(addDays(today, -1), zone), dayStart(today, zone));
    case "7d":
      return make(dayStart(addDays(today, -6), zone), null);
    case "30d":
      return make(dayStart(addDays(today, -29), zone), null);
    case "all":
      return make(null, null);
    case "custom": {
      const fromDate = (input.fromDate ?? "").trim();
      const toDate = (input.toDate ?? "").trim();
      const fromTime = (input.fromTime ?? "").trim() || "00:00";
      const toTime = (input.toTime ?? "").trim() || "23:59";
      const typed = { fromDate, fromTime, toDate, toTime };
      const fail = (error: string): StatsRange => ({ ...base, preset: "custom", from: null, to: null, ...typed, error });
      if (fromDate && !DATE.test(fromDate)) return fail("The start date is not a date.");
      if (toDate && !DATE.test(toDate)) return fail("The end date is not a date.");
      if (!TIME.test(fromTime) || !TIME.test(toTime)) return fail("Times look like 09:30.");
      if (!fromDate && !toDate) return fail("Pick a start date, an end date or both.");
      const from = fromDate ? zonedLocalToUtc(`${fromDate}T${fromTime}`, zone) : null;
      const to = toDate ? zonedLocalToUtc(`${toDate}T${toTime}`, zone) : null;
      if (fromDate && !from) return fail("The start is not a real date and time.");
      if (toDate && !to) return fail("The end is not a real date and time.");
      if (from && to && from > to) return fail("The start is after the end.");
      if (from && from.getTime() > now) return fail("The start is in the future.");
      return { ...base, from, to, ...typed };
    }
  }
}

/** The report query for Webinar Rooms (from/to as ISO; left out when open-ended). */
export function reportQuery(range: Pick<StatsRange, "from" | "to" | "bucket">): { from?: string; to?: string; bucket?: ReportBucket | "auto" } {
  return {
    ...(range.from ? { from: range.from.toISOString() } : {}),
    ...(range.to ? { to: range.to.toISOString() } : {}),
    ...(range.bucket !== "auto" ? { bucket: range.bucket } : {}),
  };
}

/** A Stats tab link for a preset (keeps the bucket choice). */
export function statsHref(base: string, params: { range: StatsPreset; bucket?: StatsBucket; fromDate?: string; fromTime?: string; toDate?: string; toTime?: string }): string {
  const q = new URLSearchParams({ range: params.range });
  if (params.range === "custom") {
    for (const key of ["fromDate", "fromTime", "toDate", "toTime"] as const) if (params[key]) q.set(key, params[key]!);
  }
  if (params.bucket && params.bucket !== "auto") q.set("bucket", params.bucket);
  return `${base}?${q.toString()}`;
}

export type TimelinePoint = { at: string; watchers: number; joins: number; clicks: number };

/**
 * The report's timeline with the empty buckets filled in (Webinar Rooms sends only buckets that
 * had something). Buckets start on whole minutes, 5 minutes, hours or UTC days. Left as sent when
 * the range is open-ended with no points, or would need more than MAX_FILLED_BUCKETS.
 */
export function fillTimeline(points: readonly TimelinePoint[], range: { from: string | null; to: string; bucket: ReportBucket }): TimelinePoint[] {
  const step = BUCKET_MS[range.bucket];
  const sorted = [...points].sort((a, b) => a.at.localeCompare(b.at));
  const to = new Date(range.to).getTime();
  const first = range.from ? new Date(range.from).getTime() : sorted[0] ? new Date(sorted[0].at).getTime() : null;
  if (first == null || !Number.isFinite(first) || !Number.isFinite(to) || first > to) return sorted;
  const start = Math.floor(first / step) * step;
  const end = Math.floor(to / step) * step;
  if ((end - start) / step + 1 > MAX_FILLED_BUCKETS) return sorted;
  const byAt = new Map(sorted.map((p) => [new Date(p.at).getTime(), p]));
  const out: TimelinePoint[] = [];
  for (let t = start; t <= end; t += step) {
    const p = byAt.get(t);
    out.push(p ? { ...p, at: new Date(t).toISOString() } : { at: new Date(t).toISOString(), watchers: 0, joins: 0, clicks: 0 });
  }
  return out;
}

/** An axis label for a bucket: a time for minute/5-minute/hour buckets, a date for days. */
export function bucketLabel(at: string, bucket: ReportBucket, zone: string, withDay = false): string {
  const date = new Date(at);
  // Day buckets are whole UTC days in Webinar Rooms, so they are named by their UTC date.
  if (bucket === "day") return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric" }).format(date);
  const time = new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric", minute: "2-digit" }).format(date);
  if (!withDay) return time;
  const day = new Intl.DateTimeFormat("en-US", { timeZone: zone, month: "short", day: "numeric" }).format(date);
  return `${day} ${time}`;
}

/**
 * True when part of the range is before minute-by-minute tracking began, so watch time,
 * watchers and timed clicks there are missing (sign-ups, questions and chat still count).
 */
export function beforeTracking(range: { from: string | null; trackedSince: string | null }): boolean {
  if (!range.trackedSince) return false;
  return range.from == null || new Date(range.from).getTime() < new Date(range.trackedSince).getTime();
}

/** A count from the report, or null when an older Webinar Rooms build did not send it. */
export function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** A count for a stat card: "—" when missing. */
export function showNum(value: number | null, suffix = ""): string {
  return value == null ? "—" : `${value.toLocaleString("en-US")}${suffix}`;
}

/** "Stats since <date>" for an active reset. */
export function resetNote(statsResetAt: string | null | undefined, zone: string): string | null {
  if (!statsResetAt) return null;
  const at = new Date(statsResetAt);
  return Number.isNaN(at.getTime()) ? null : `Stats since ${formatZoned(at, zone, { weekday: false, year: true })}`;
}

/**
 * Who may reset a room's stats: PubCommand platform admins (super admin or admin), signed in as
 * themselves with a ready staff session. Never organization admins, never while viewing as
 * someone else (impersonation), never an AI agent.
 */
export function canResetRoomStats(input: { staffRole: PlatformRole | null | undefined; staffReady: boolean; impersonating: boolean; agent: boolean }): boolean {
  return hasFullPlatformAccess(input.staffRole) && input.staffReady && !input.impersonating && !input.agent;
}
