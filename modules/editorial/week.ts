/**
 * The "This week" strip on the list view: Monday to Friday of a week, with the live events of each day: events
 * (event date through its end date) and the calendar items the page passes in on their mail date (the List passes
 * livestreams and promo launches, including the ones a publishing schedule put there). Days are "YYYY-MM-DD" in the team's calendar terms (today comes
 * from todayIn(), US Eastern), never UTC timestamps.
 */
import { addDays, fmtDay, mondayOf } from "./dates";

export { mondayOf };

export const WEEKDAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"] as const;


/** Clamp a ?week= offset to a sane whole number of weeks. */
export function weekOffset(raw: string | null | undefined): number {
  const n = Number.parseInt(raw ?? "", 10);
  return Number.isFinite(n) ? Math.max(-104, Math.min(104, n)) : 0;
}

export function weekTitle(offset: number): string {
  if (offset === 0) return "This week";
  if (offset === 1) return "Next week";
  if (offset === -1) return "Last week";
  return "Week of";
}

export type WeekEvent = { id: string; name: string; eventDate: string | null; eventEnd: string | null };

/** A calendar item (issue type): it shows on its mail date. */
export type WeekIssue = { id: string; title: string; publicationCode: string; mailDate: string | null };

export type WeekDay<T, I = never> = { name: string; date: string; label: string; isToday: boolean; events: T[]; issues: I[] };

/** A day's card shows this many items; the rest are "+N more", a link to the List for that day. */
export const WEEK_DAY_LIMIT = 6;

/** "/editorial?f=1&from=…&to=…&itype=live": the List showing the live items of one day (what the strip shows). */
export function dayListHref(date: string): string {
  return `/editorial?${new URLSearchParams({ f: "1", from: date, to: date, itype: "live" }).toString()}`;
}

/**
 * The five weekdays of the week `offset` weeks from today's, each with its events sorted by name and its issues
 * (every item type) sorted by publication code, then title. `total` counts every item in the week once.
 */
export function weekStrip<T extends WeekEvent, I extends WeekIssue = never>(
  events: T[],
  today: string,
  offset: number,
  issues: I[] = [],
): { days: WeekDay<T, I>[]; range: string; total: number; title: string } {
  const monday = addDays(mondayOf(today), offset * 7);
  const days = WEEKDAY_NAMES.map((name, i) => {
    const date = addDays(monday, i);
    const onDay = events
      .filter((e) => {
        if (!e.eventDate) return false;
        const end = e.eventEnd && e.eventEnd >= e.eventDate ? e.eventEnd : e.eventDate;
        return date >= e.eventDate && date <= end;
      })
      .sort((a, b) => a.name.localeCompare(b.name));
    const mailing = issues.filter((i) => i.mailDate === date).sort((a, b) => a.publicationCode.localeCompare(b.publicationCode) || a.title.localeCompare(b.title));
    return { name, date, label: fmtDay(date), isToday: date === today, events: onDay, issues: mailing };
  });
  const total = new Set(days.flatMap((d) => d.events.map((e) => `e:${e.id}`))).size + days.reduce((n, d) => n + d.issues.length, 0);
  return { days, range: `${days[0]!.label} – ${days[4]!.label}`, total, title: weekTitle(offset) };
}

/** Left-border color for an event card, by event type. Known types get fixed colors. */
const TYPE_COLORS: Record<string, string> = {
  "sales event": "#12b76a",
  "editorial event": "#2563eb",
  "member event": "#7f56d9",
  "partner event": "#f79009",
};
const FALLBACK = ["#0e9384", "#dd2590", "#4e5ba6", "#ca8504", "#e04f16", "#6172f3"];

export function eventTypeColor(type: string | null | undefined): string {
  const key = (type ?? "").trim().toLowerCase();
  if (!key) return "#98a2b3";
  if (TYPE_COLORS[key]) return TYPE_COLORS[key]!;
  let h = 0;
  for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return FALLBACK[h % FALLBACK.length]!;
}
