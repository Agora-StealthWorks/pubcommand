/**
 * Publishing schedules: how often a publication sends, kept on its Publication Setup record
 * (calendar_publications.publishing_schedule). The Editorial planner turns a schedule into issue
 * slots. Slots are computed here, never stored, so nothing duplicates calendar_issues.
 *
 * Every date is a "day" string "YYYY-MM-DD" with no time zone; the send time is display only. So a
 * daylight-saving change can never move a slot to another day.
 */
import { marketHoliday } from "@pubcommand/market/holidays";
import { ITEM_CATEGORIES, ITEM_CATEGORY_PLURALS, type ItemCategory } from "./categories";
import { addDays, diffDays, isDay, mondayOf, todayIn, weekday } from "./dates";

export const SCHEDULE_KINDS = ["none", "daily", "weekdays", "weekly", "biweekly", "monthly", "custom"] as const;
export type ScheduleKind = (typeof SCHEDULE_KINDS)[number];
export const HOLIDAY_RULES = ["skip", "next", "keep"] as const;
export type HolidayRule = (typeof HOLIDAY_RULES)[number];

export type MonthlyRule = { mode: "nth"; nth: number; weekday: number } | { mode: "day"; day: number };

export type PublishingSchedule = {
  kind: ScheduleKind;
  /** Weekly and every other week: the weekdays it sends, 0 = Sunday … 6 = Saturday. */
  days: number[];
  /** Monthly: the nth weekday (nth 1–4, or -1 for the last) or a day of the month (1–31; short months use their last day). */
  monthly: MonthlyRule | null;
  /** Custom: the send dates. */
  dates: string[];
  /** What happens on a US market holiday: skip it, move to the next business day, or publish anyway. */
  holidays: HolidayRule;
  /** "HH:MM", 24-hour. Display only. */
  sendTime: string | null;
  timeZone: string;
  /**
   * How far ahead the planner and the Calendar show slots, in weeks. null = Indefinite: a rolling window that never
   * ends, a set length ahead by kind (ROLLING_WINDOW: two weeks for daily and weekdays, six for weekly and every other
   * week, three months for monthly, six months for set dates). As each day passes, one more comes in at the far end.
   */
  aheadWeeks: number | null;
  /** The first day it sends from. Every other week: required, its week (Monday to Sunday) is the first week that sends. */
  startsOn: string | null;
  endsOn: string | null;
  /** Free notes (the old free-text frequency lands here when it could not be read). */
  note: string | null;
  // Every schedule with slots is on the Calendar (apps/web/src/features/calendar/schedule-feed.ts): its slots up to
  // the plan-ahead horizon are real calendar items linked to it. The old opt-in switch (`addToCalendar` in stored
  // JSON) is ignored.
};

export const TIME_ZONES: readonly (readonly [string, string])[] = [
  ["America/New_York", "ET"],
  ["America/Chicago", "CT"],
  ["America/Denver", "MT"],
  ["America/Los_Angeles", "PT"],
  ["Europe/London", "UK"],
  ["UTC", "UTC"],
];
export const TIME_ZONE_NAMES: Record<string, string> = {
  "America/New_York": "Eastern Time (ET)",
  "America/Chicago": "Central Time (CT)",
  "America/Denver": "Mountain Time (MT)",
  "America/Los_Angeles": "Pacific Time (PT)",
  "Europe/London": "UK time",
  UTC: "UTC",
};
export const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
export const WEEKDAY_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
export const NTH_LABELS: Record<string, string> = { "1": "1st", "2": "2nd", "3": "3rd", "4": "4th", "-1": "last" };
export const HOLIDAY_LABELS: Record<HolidayRule, string> = {
  skip: "Skip market holidays",
  next: "Move to next business day",
  keep: "Publish anyway",
};
export const MAX_AHEAD_WEEKS = 26;
/** The form (and agent) value for "Plan this far ahead: Indefinite" (stored as aheadWeeks: null). */
export const INDEFINITE = "indefinite";
export const MAX_CUSTOM_DATES = 200;
/** The planner never computes more than this many days at once. */
export const MAX_RANGE_DAYS = 400;

export function emptySchedule(kind: ScheduleKind = "none"): PublishingSchedule {
  return {
    kind,
    days: kind === "weekly" || kind === "biweekly" ? [2] : [],
    monthly: kind === "monthly" ? { mode: "nth", nth: 1, weekday: 1 } : null,
    dates: [],
    // Every day includes weekends, where market holidays rarely matter: it publishes anyway by default.
    holidays: kind === "weekdays" ? "skip" : kind === "daily" ? "keep" : "next",
    sendTime: null,
    timeZone: "America/New_York",
    aheadWeeks: kind === "monthly" ? 8 : kind === "biweekly" ? 6 : kind === "weekly" ? 4 : 2,
    startsOn: null,
    endsOn: null,
    note: null,
  };
}

const isKind = (v: unknown): v is ScheduleKind => typeof v === "string" && (SCHEDULE_KINDS as readonly string[]).includes(v);
const isRule = (v: unknown): v is HolidayRule => typeof v === "string" && (HOLIDAY_RULES as readonly string[]).includes(v);
const isTime = (v: unknown): v is string => typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const clampInt = (v: unknown, min: number, max: number, fallback: number) => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
};
const weekdays = (v: unknown): number[] =>
  Array.isArray(v) ? [...new Set(v.map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6))].sort((a, b) => a - b) : [];

function monthlyOf(v: unknown): MonthlyRule | null {
  if (!v || typeof v !== "object") return null;
  const m = v as Record<string, unknown>;
  if (m.mode === "day") {
    const day = clampInt(m.day, 1, 31, 0);
    return day ? { mode: "day", day } : null;
  }
  if (m.mode === "nth") {
    const nth = Number(m.nth);
    const wd = clampInt(m.weekday, 0, 6, -1);
    return [1, 2, 3, 4, -1].includes(nth) && wd >= 0 ? { mode: "nth", nth, weekday: wd } : null;
  }
  return null;
}

/** A stored schedule (JSON) → a valid schedule, or null when there is none. Tolerant of old or partial values. */
export function parseSchedule(value: unknown): PublishingSchedule | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  if (!isKind(v.kind)) return null;
  const base = emptySchedule(v.kind);
  return {
    kind: v.kind,
    days: weekdays(v.days),
    monthly: monthlyOf(v.monthly),
    dates: Array.isArray(v.dates) ? [...new Set(v.dates.filter((d): d is string => isDay(d as string)))].sort().slice(0, MAX_CUSTOM_DATES) : [],
    holidays: isRule(v.holidays) ? v.holidays : base.holidays,
    sendTime: isTime(v.sendTime) ? v.sendTime : null,
    timeZone: typeof v.timeZone === "string" && TIME_ZONE_NAMES[v.timeZone] ? v.timeZone : "America/New_York",
    aheadWeeks: v.aheadWeeks === null ? null : clampInt(v.aheadWeeks, 1, MAX_AHEAD_WEEKS, base.aheadWeeks ?? 2),
    startsOn: isDay(v.startsOn as string) ? (v.startsOn as string) : null,
    endsOn: isDay(v.endsOn as string) ? (v.endsOn as string) : null,
    note: typeof v.note === "string" && v.note.trim() ? v.note.trim().slice(0, 500) : null,
  };
}

/**
 * A publication's schedules, one per category (Issue, Update, Livestream), each optional. Stored as
 * calendar_publications.publishing_schedule = { "issue": {…}, "update": {…}, "livestream": {…} } with only the
 * categories that have one. An older value that is a single schedule (it has `kind`) is the Issue schedule.
 */
export type PublishingSchedules = Record<ItemCategory, PublishingSchedule | null>;

export function emptySchedules(): PublishingSchedules {
  return { issue: null, update: null, livestream: null };
}

/** The stored JSON → one schedule (or null) per category. */
export function parseSchedules(value: unknown): PublishingSchedules {
  const out = emptySchedules();
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  const v = value as Record<string, unknown>;
  if ("kind" in v) {
    out.issue = parseSchedule(v);
    return out;
  }
  for (const category of ITEM_CATEGORIES) out[category] = parseSchedule(v[category]);
  return out;
}

/** Schedules → the JSON to store: only the categories that have one (null when none does). */
export function schedulesJson(all: PublishingSchedules): Record<string, PublishingSchedule> | null {
  const out: Record<string, PublishingSchedule> = {};
  for (const category of ITEM_CATEGORIES) {
    const s = all[category];
    if (s) out[category] = s;
  }
  return Object.keys(out).length ? out : null;
}

/** True when any category's schedule produces slots. */
export function anySlots(all: PublishingSchedules | null | undefined): boolean {
  return Boolean(all && ITEM_CATEGORIES.some((c) => hasSlots(all[c])));
}

/**
 * Every category's schedule in plain words: "Weekly on Tuesday · Updates: Every day · Livestreams: Monthly on the
 * 1st Monday". The Issue schedule comes first without a name; "No schedule" when none produces slots.
 */
export function schedulesWords(all: PublishingSchedules): string {
  const parts = ITEM_CATEGORIES.filter((c) => hasSlots(all[c])).map((c) => (c === "issue" ? scheduleWords(all[c]) : `${ITEM_CATEGORY_PLURALS[c]}: ${scheduleWords(all[c])}`));
  return parts.length ? parts.join(" · ") : "No schedule";
}

/** True when the schedule produces slots. */
export function hasSlots(s: PublishingSchedule | null): s is PublishingSchedule {
  if (!s) return false;
  if (s.kind === "weekdays" || s.kind === "daily") return true;
  if (s.kind === "weekly") return s.days.length > 0;
  if (s.kind === "biweekly") return s.days.length > 0 && s.startsOn !== null;
  if (s.kind === "monthly") return s.monthly !== null;
  if (s.kind === "custom") return s.dates.length > 0;
  return false;
}

export type FormLike = { get(name: string): unknown; getAll(name: string): unknown[] };


/**
 * The schedule editor's form → a schedule, or the first problem in plain words. `today` (default: today in ET) is
 * where an every-other-week schedule starts when no first week is given.
 */
export function scheduleFromForm(form: FormLike, today: string = todayIn()): { ok: true; schedule: PublishingSchedule } | { ok: false; error: string } {
  const text = (name: string, max = 200) => String(form.get(name) ?? "").trim().slice(0, max);
  const kind = text("kind", 20);
  if (!isKind(kind)) return { ok: false, error: "Pick how often it sends." };
  const s = emptySchedule(kind);
  const weekly = kind === "weekly" || kind === "biweekly";
  s.days = weekly ? weekdays(form.getAll("days")) : [];
  if (weekly && !s.days.length) return { ok: false, error: "Pick at least one day of the week." };
  if (kind === "monthly") {
    s.monthly = text("monthlyMode", 10) === "day" ? monthlyOf({ mode: "day", day: Number(text("monthDay", 3)) }) : monthlyOf({ mode: "nth", nth: Number(text("nth", 3)), weekday: Number(text("monthWeekday", 2)) });
    if (!s.monthly) return { ok: false, error: "Pick which day of the month it sends (a day from 1 to 31, or a weekday)." };
  }
  if (kind === "custom") {
    const raw = text("dates", 20_000).split(/[\s,;]+/).filter(Boolean);
    const bad: string | undefined = raw.find((d) => !isDay(d));
    if (bad) return { ok: false, error: `"${String(bad).slice(0, 20)}" is not a date. Use YYYY-MM-DD, one per line.` };
    s.dates = [...new Set(raw)].sort();
    if (s.dates.length > MAX_CUSTOM_DATES) return { ok: false, error: `Up to ${MAX_CUSTOM_DATES} dates.` };
    if (!s.dates.length) return { ok: false, error: "Add at least one send date." };
  }
  const rule = text("holidays", 10);
  s.holidays = isRule(rule) ? rule : s.holidays;
  const time = text("sendTime", 5);
  if (time && !isTime(time)) return { ok: false, error: "Send time must look like 07:00." };
  s.sendTime = time || null;
  const zone = text("timeZone", 60);
  s.timeZone = TIME_ZONE_NAMES[zone] ? zone : "America/New_York";
  const aheadText = text("aheadWeeks", 12).toLowerCase();
  const ahead = Number(aheadText);
  if (aheadText === INDEFINITE) s.aheadWeeks = null;
  else {
    if (kind !== "none" && !(Number.isInteger(ahead) && ahead >= 1 && ahead <= MAX_AHEAD_WEEKS)) return { ok: false, error: `Plan ahead must be 1 to ${MAX_AHEAD_WEEKS} weeks, or Indefinite.` };
    s.aheadWeeks = Number.isInteger(ahead) && ahead >= 1 && ahead <= MAX_AHEAD_WEEKS ? ahead : s.aheadWeeks;
  }
  const startsOn = text("startsOn", 10);
  const endsOn = text("endsOn", 10);
  if (startsOn && !isDay(startsOn)) return { ok: false, error: "The start date is not a date." };
  if (endsOn && !isDay(endsOn)) return { ok: false, error: "The end date is not a date." };
  if (startsOn && endsOn && endsOn < startsOn) return { ok: false, error: "The end date is before the start date." };
  // Every other week counts its weeks from the first week: the Monday of the week picked, this week when empty.
  s.startsOn = kind === "biweekly" ? mondayOf(startsOn || (isDay(today) ? today : todayIn())) : startsOn || null;
  if (s.startsOn && endsOn && endsOn < s.startsOn) return { ok: false, error: "The end date is before the first week." };
  s.endsOn = endsOn || null;
  s.note = text("note", 500) || null;
  return { ok: true, schedule: s };
}

const sameDays = (a: number[], b: number[]) => a.length === b.length && a.every((v, i) => v === b[i]);

/**
 * The plain frequency word for readers and the Brain ("Weekdays", "Weekly", "Monthly"…). Stored in
 * calendar_publications.frequency on every schedule save, so websites and Brain notes that read
 * `frequency` follow the schedule. Null when the schedule produces no slots.
 */
export function frequencyLabel(s: PublishingSchedule | null): string | null {
  if (!hasSlots(s)) return null;
  if (s.kind === "weekdays") return "Weekdays";
  if (s.kind === "daily") return "Daily";
  if (s.kind === "biweekly") return "Every other week";
  if (s.kind === "monthly") return "Monthly";
  if (s.kind === "custom") return "On set dates";
  if (sameDays(s.days, [1, 2, 3, 4, 5])) return "Weekdays";
  if (s.days.length === 7) return "Daily";
  if (s.days.length === 1) return "Weekly";
  return "Several times a week";
}

/** "Every other Tuesday", "Every other week on Tue, Thu". */
function everyOtherWeek(days: number[]): string {
  return days.length === 1 ? `Every other ${WEEKDAY_LONG[days[0]!]}` : `Every other week on ${days.map((d) => WEEKDAY_SHORT[d]!).join(", ")}`;
}

function dayList(days: number[]): string {
  const names = days.map((d) => WEEKDAY_SHORT[d]!);
  return names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** "Mon–Fri", "Every Tuesday", "Monthly · 2nd Wednesday", "12 set dates", "No schedule". */
export function scheduleSummary(s: PublishingSchedule | null): string {
  if (!hasSlots(s)) return "No schedule";
  if (s.kind === "daily") return "Every day";
  if (s.kind === "biweekly") return everyOtherWeek(s.days);
  if (s.kind === "weekdays" || (s.kind === "weekly" && sameDays(s.days, [1, 2, 3, 4, 5]))) return "Weekdays, Mon–Fri";
  if (s.kind === "weekly") return s.days.length === 1 ? `Every ${WEEKDAY_LONG[s.days[0]!]}` : s.days.length === 7 ? "Every day" : dayList(s.days);
  if (s.kind === "monthly" && s.monthly) {
    return s.monthly.mode === "nth" ? `Monthly · ${NTH_LABELS[String(s.monthly.nth)]} ${WEEKDAY_LONG[s.monthly.weekday]}` : `Monthly · day ${s.monthly.day}`;
  }
  return `${s.dates.length} set date${s.dates.length === 1 ? "" : "s"}`;
}

/**
 * The schedule in plain words for the Settings → Calendar table: "Every day", "Weekdays", "Weekly on Tuesday", "Tue & Thu",
 * "Every other Tuesday", "Every other week on Tue, Thu",
 * "Every day", "Monthly on the 2nd Wednesday", "Monthly on day 15", "12 set dates", "No schedule".
 */
export function scheduleWords(s: PublishingSchedule | null): string {
  if (!hasSlots(s)) return "No schedule";
  if (s.kind === "daily") return "Every day";
  if (s.kind === "biweekly") return everyOtherWeek(s.days);
  if (s.kind === "weekdays" || (s.kind === "weekly" && sameDays(s.days, [1, 2, 3, 4, 5]))) return "Weekdays";
  if (s.kind === "weekly") {
    if (s.days.length === 7) return "Every day";
    if (s.days.length === 1) return `Weekly on ${WEEKDAY_LONG[s.days[0]!]}`;
    const names = s.days.map((d) => WEEKDAY_SHORT[d]!);
    return `${names.slice(0, -1).join(", ")} & ${names[names.length - 1]}`;
  }
  if (s.kind === "monthly" && s.monthly) {
    return s.monthly.mode === "nth" ? `Monthly on the ${NTH_LABELS[String(s.monthly.nth)]} ${WEEKDAY_LONG[s.monthly.weekday]}` : `Monthly on day ${s.monthly.day}`;
  }
  return `${s.dates.length} set date${s.dates.length === 1 ? "" : "s"}`;
}

/** "07:00" + ET → "7:00 a.m. ET". Empty when no time is set. */
export function sendTimeLabel(s: Pick<PublishingSchedule, "sendTime" | "timeZone"> | null): string {
  const m = /^(\d{2}):(\d{2})$/.exec(s?.sendTime ?? "");
  if (!m) return "";
  const h = Number(m[1]);
  const zone = TIME_ZONES.find(([id]) => id === s?.timeZone)?.[1] ?? "ET";
  return `${h % 12 || 12}:${m[2]} ${h < 12 ? "a.m." : "p.m."} ${zone}`;
}

function daysInMonth(day: string): number {
  return new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)), 0)).getUTCDate();
}

/** True when the schedule's own rule (before holidays, start and end) sends on this day. */
export function matchesRule(s: PublishingSchedule, day: string): boolean {
  const wd = weekday(day);
  if (s.kind === "daily") return true;
  if (s.kind === "weekdays") return wd >= 1 && wd <= 5;
  if (s.kind === "weekly") return s.days.includes(wd);
  if (s.kind === "biweekly") {
    // Weeks of the first week +0, +2, +4…, counted in whole days (no time zones); never before the first week.
    if (!s.startsOn || !s.days.includes(wd)) return false;
    const weeks = diffDays(mondayOf(s.startsOn), mondayOf(day)) / 7;
    return weeks >= 0 && weeks % 2 === 0;
  }
  if (s.kind === "custom") return s.dates.includes(day);
  if (s.kind === "monthly" && s.monthly) {
    const dom = Number(day.slice(8, 10));
    const last = daysInMonth(day);
    if (s.monthly.mode === "day") return dom === Math.min(s.monthly.day, last);
    if (wd !== s.monthly.weekday) return false;
    return s.monthly.nth === -1 ? dom + 7 > last : Math.ceil(dom / 7) === s.monthly.nth;
  }
  return false;
}

export type HolidayOf = (day: string) => string | null;

/** One day the schedule touches: a send, or a send a market holiday skipped or moved. */
export type ScheduledDay =
  | { date: string; kind: "send"; movedFrom?: string; holiday?: string }
  | { date: string; kind: "holiday-skipped"; holiday: string }
  | { date: string; kind: "holiday-moved"; holiday: string; movedTo: string };

function nextBusinessDay(day: string, holidayOf: HolidayOf): string {
  let next = addDays(day, 1);
  for (let i = 0; i < 14; i += 1) {
    const wd = weekday(next);
    if (wd !== 0 && wd !== 6 && !holidayOf(next)) return next;
    next = addDays(next, 1);
  }
  return next;
}

/**
 * Every day from `from` to `to` (inclusive) the schedule sends on, with its holiday rule applied:
 * "skip" marks the day skipped, "next" moves the send to the next business day (dropped when that day
 * already has a send, so a Mon–Fri letter never gets two issues on Tuesday), "keep" sends anyway.
 * Weekends are not holidays: a schedule that sends on Saturday keeps it.
 */
export function scheduledDays(s: PublishingSchedule | null, from: string, to: string, holidayOf: HolidayOf = marketHoliday): ScheduledDay[] {
  if (!hasSlots(s) || !isDay(from) || !isDay(to) || to < from) return [];
  const start = s.startsOn && s.startsOn > from ? s.startsOn : from;
  const end = s.endsOn && s.endsOn < to ? s.endsOn : to;
  if (end < start) return [];
  // Look a little before the range: a holiday just before it can move a send into it.
  const lookBack = s.holidays === "next" ? 10 : 0;
  const rawStart = s.startsOn && s.startsOn > addDays(start, -lookBack) ? s.startsOn : addDays(start, -lookBack);
  // And past it: whether a holiday's send moves onto a day that already sends depends on days after the range, so
  // every range (this week, next week) gives the same answer.
  const lookAhead = addDays(end, 14);
  const rawEnd = s.endsOn && s.endsOn < lookAhead ? s.endsOn : lookAhead;
  const raw: string[] = [];
  for (let day = rawStart, n = 0; day <= rawEnd && n < MAX_RANGE_DAYS + lookBack + 14; day = addDays(day, 1), n += 1) {
    if (matchesRule(s, day)) raw.push(day);
  }
  const rawSet = new Set(raw);
  const out: ScheduledDay[] = [];
  const sends = new Set<string>();
  for (const day of raw) {
    const holiday = holidayOf(day);
    if (!holiday || s.holidays === "keep") {
      if (!sends.has(day)) {
        sends.add(day);
        out.push(holiday ? { date: day, kind: "send", holiday } : { date: day, kind: "send" });
      }
      continue;
    }
    if (s.holidays === "skip") {
      out.push({ date: day, kind: "holiday-skipped", holiday });
      continue;
    }
    const moved = nextBusinessDay(day, holidayOf);
    if (rawSet.has(moved) || sends.has(moved) || (s.endsOn && moved > s.endsOn)) {
      out.push({ date: day, kind: "holiday-skipped", holiday });
    } else {
      out.push({ date: day, kind: "holiday-moved", holiday, movedTo: moved });
      sends.add(moved);
      out.push({ date: moved, kind: "send", movedFrom: day, holiday });
    }
  }
  return out.filter((d) => d.date >= start && d.date <= end).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.kind === "send" ? 1 : -1));
}

/** The next `count` send days from `from` (inclusive), looking at most a year ahead. */
export function nextSendDays(s: PublishingSchedule | null, from: string, count: number, holidayOf: HolidayOf = marketHoliday): string[] {
  if (!hasSlots(s)) return [];
  return scheduledDays(s, from, addDays(from, 366), holidayOf)
    .filter((d) => d.kind === "send")
    .slice(0, count)
    .map((d) => d.date);
}

/**
 * Indefinite (aheadWeeks null): how far ahead the rolling window reaches, by kind. It never ends: the daily feed job
 * tops it up, so as each date passes one more comes in at the far end.
 */
export const ROLLING_WINDOW: Record<ScheduleKind, { days?: number; months?: number; words: string }> = {
  none: { days: 14, words: "2 weeks" },
  daily: { days: 14, words: "2 weeks" },
  weekdays: { days: 14, words: "2 weeks" },
  weekly: { days: 42, words: "6 weeks" },
  biweekly: { days: 42, words: "6 weeks" },
  monthly: { months: 3, words: "3 months" },
  custom: { months: 6, words: "6 months" },
};

/** The same day `months` months later (a short month uses its last day). */
function addMonths(day: string, months: number): string {
  const y = Number(day.slice(0, 4));
  const m = Number(day.slice(5, 7)) - 1 + months;
  const target = new Date(Date.UTC(y, m, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(Number(day.slice(8, 10)), last));
  return target.toISOString().slice(0, 10);
}

/**
 * The last day the planner and the Calendar show slots for this schedule, counted from today: the plan-ahead weeks,
 * or for Indefinite its rolling window (ROLLING_WINDOW).
 */
export function horizonEnd(s: Pick<PublishingSchedule, "aheadWeeks" | "kind">, today: string): string {
  if (s.aheadWeeks !== null) return addDays(today, s.aheadWeeks * 7 - 1);
  const w = ROLLING_WINDOW[s.kind];
  return w.months ? addDays(addMonths(today, w.months), -1) : addDays(today, (w.days ?? 14) - 1);
}

/** "4 weeks", "1 week", "Indefinite (keeps going, always 2 weeks ahead)". */
export function aheadLabel(s: Pick<PublishingSchedule, "aheadWeeks" | "kind">): string {
  return s.aheadWeeks === null ? indefiniteLabel(s.kind) : `${s.aheadWeeks} week${s.aheadWeeks === 1 ? "" : "s"}`;
}

/** "Indefinite (keeps going, always 2 weeks ahead)". */
export function indefiniteLabel(kind: ScheduleKind): string {
  return `Indefinite (keeps going, always ${ROLLING_WINDOW[kind].words} ahead)`;
}
