/**
 * The Editorial planner (Calendar → Planner): the issue slots each publication's publishing schedule
 * implies, matched to the real issues (calendar_issues, by publication code and mail date) and to the
 * dates someone skipped (editorial_schedule_skips). Pure: the page loads the rows, this lays them out.
 *
 * A day can hold several issues for one publication (a regular issue and a bonus). The schedule's
 * slots on a day are filled by that day's issues in order; issues beyond the slots show as extra
 * entries; slots left over show as open ("unplanned").
 */
import { addDays, weekday } from "./dates";
import { hasSlots, horizonEnd, nextSendDays, scheduledDays, type HolidayOf, type PublishingSchedule, type ScheduledDay } from "./schedule";
import { marketHoliday } from "@pubcommand/market/holidays";

export type SlotStatus = "unplanned" | "assigned" | "ready" | "published";

export const SLOT_STATUS_LABELS: Record<SlotStatus, string> = {
  unplanned: "Unplanned",
  assigned: "Assigned",
  ready: "Ready",
  published: "Published",
};

/** The issue's status in the planner: Sent → published, Scheduled → ready, anything else → assigned. */
export function slotStatusOf(issueStatus: string | null | undefined): Exclude<SlotStatus, "unplanned"> {
  const s = (issueStatus ?? "").trim().toLowerCase();
  if (s === "sent" || s === "published" || s === "mailed") return "published";
  if (s === "scheduled" || s === "ready" || s === "approved") return "ready";
  return "assigned";
}

/** The planner shows this many weeks at a time. */
export const RANGE_WEEKS = [1, 2, 4, 8] as const;

/** The title an issue gets when it is planned before anyone picks a topic. */
export const TOPIC_TBD = "Topic TBD";

export type PlannerPublication = { id: string; code: string; name: string; color: string; schedule: PublishingSchedule | null };
export type PlannerIssue = { id: string; publicationCode: string; mailDate: string; title: string; status: string; issueType: string | null; writer: string | null; subject: string | null };
export type PlannerSkip = { id: string; publicationId: string; date: string; reason: string | null; by: string | null };
export type PlannerEvent = { id: string; name: string; eventType: string | null; date: string; startTime: string | null };

export type PlannerEntry =
  | { kind: "issue"; issue: PlannerIssue; status: Exclude<SlotStatus, "unplanned">; extra: boolean }
  | { kind: "open"; past: boolean; beyondHorizon: boolean; movedFrom?: string }
  | { kind: "skipped"; skip: PlannerSkip }
  | { kind: "holiday"; holiday: string; movedTo?: string };

export type PlannerRow = {
  publication: PlannerPublication;
  /** day → entries, only for days that have any. */
  cells: Record<string, PlannerEntry[]>;
  /** The next send day after the range, when the range shows none. */
  nextDate: string | null;
};

export type PlannerCounts = {
  slots: number;
  unplanned: number;
  assigned: number;
  ready: number;
  published: number;
  skipped: number;
  holidaySkipped: number;
  extra: number;
  liveEvents: number;
};

export type Planner = {
  days: string[];
  rows: PlannerRow[];
  events: Record<string, PlannerEvent[]>;
  counts: PlannerCounts;
  /** Open slots from today through the next 7 days, per publication (for the "still to plan" note). */
  dueSoon: { publication: PlannerPublication; dates: string[] }[];
  /** The market holidays in the range (day → name). */
  holidays: Record<string, string>;
};

/** Events shown in the planner's Live events row: editorial events and paid fulfillment. */
export function isLiveEventType(eventType: string | null | undefined): boolean {
  const t = (eventType ?? "").toLowerCase();
  return t.includes("editorial") || t.includes("fulfil") || t.includes("fulfill");
}

/** The Monday on or before a day. */
export function weekStart(day: string): string {
  return addDays(day, -((weekday(day) + 6) % 7));
}

export function buildPlanner(input: {
  publications: readonly PlannerPublication[];
  issues: readonly PlannerIssue[];
  skips: readonly PlannerSkip[];
  events?: readonly PlannerEvent[];
  from: string;
  to: string;
  today: string;
  holidayOf?: HolidayOf;
}): Planner {
  const holidayOf = input.holidayOf ?? marketHoliday;
  const days: string[] = [];
  for (let d = input.from; d <= input.to && days.length < 400; d = addDays(d, 1)) days.push(d);
  const counts: PlannerCounts = { slots: 0, unplanned: 0, assigned: 0, ready: 0, published: 0, skipped: 0, holidaySkipped: 0, extra: 0, liveEvents: 0 };
  const soonEnd = addDays(input.today, 7);
  const dueSoon: Planner["dueSoon"] = [];
  const holidays: Record<string, string> = {};
  for (const d of days) {
    const h = holidayOf(d);
    if (h) holidays[d] = h;
  }

  const issuesByKey = new Map<string, PlannerIssue[]>();
  for (const issue of input.issues) {
    if (issue.mailDate < input.from || issue.mailDate > input.to) continue;
    const key = `${issue.publicationCode}|${issue.mailDate}`;
    issuesByKey.set(key, [...(issuesByKey.get(key) ?? []), issue]);
  }
  const skipByKey = new Map(input.skips.map((s) => [`${s.publicationId}|${s.date}`, s]));

  const rows: PlannerRow[] = [];
  for (const publication of input.publications) {
    const schedule = hasSlots(publication.schedule) ? publication.schedule : null;
    const scheduled = schedule ? scheduledDays(schedule, input.from, input.to, holidayOf) : [];
    const horizon = schedule ? horizonEnd(schedule, input.today) : input.to;
    const cells: Record<string, PlannerEntry[]> = {};
    const add = (day: string, entry: PlannerEntry) => {
      cells[day] = [...(cells[day] ?? []), entry];
    };
    const slotsOn = new Map<string, { movedFrom?: string }[]>();
    for (const d of scheduled) {
      if (d.kind === "send") slotsOn.set(d.date, [...(slotsOn.get(d.date) ?? []), d.movedFrom ? { movedFrom: d.movedFrom } : {}]);
    }
    const soon: string[] = [];
    for (const day of days) {
      const slots = slotsOn.get(day) ?? [];
      const issues = issuesByKey.get(`${publication.code}|${day}`) ?? [];
      const skip = skipByKey.get(`${publication.id}|${day}`);
      const marker = scheduled.find((d): d is Exclude<ScheduledDay, { kind: "send" }> => d.date === day && d.kind !== "send");
      issues.forEach((issue, i) => {
        const status = slotStatusOf(issue.status);
        const extra = i >= slots.length;
        add(day, { kind: "issue", issue, status, extra });
        counts[status] += 1;
        if (extra) counts.extra += 1;
      });
      counts.slots += slots.length;
      const open = slots.slice(issues.length);
      if (open.length && skip) {
        add(day, { kind: "skipped", skip });
        counts.skipped += open.length;
      } else {
        for (const slot of open) {
          const past = day < input.today;
          const beyondHorizon = day > horizon;
          add(day, { kind: "open", past, beyondHorizon, ...(slot.movedFrom ? { movedFrom: slot.movedFrom } : {}) });
          if (!past) counts.unplanned += 1;
          if (!past && day <= soonEnd) soon.push(day);
        }
      }
      if (marker && !issues.length) {
        add(day, marker.kind === "holiday-moved" ? { kind: "holiday", holiday: marker.holiday, movedTo: marker.movedTo } : { kind: "holiday", holiday: marker.holiday });
        if (marker.kind === "holiday-skipped") counts.holidaySkipped += 1;
      }
    }
    const showsAny = Object.keys(cells).length > 0;
    if (!schedule && !showsAny) continue;
    const anySend = scheduled.some((d) => d.kind === "send");
    rows.push({ publication, cells, nextDate: schedule && !anySend ? (nextSendDays(schedule, addDays(input.to, 1), 1, holidayOf)[0] ?? null) : null });
    if (soon.length) dueSoon.push({ publication, dates: soon });
  }

  const events: Record<string, PlannerEvent[]> = {};
  for (const event of input.events ?? []) {
    if (!isLiveEventType(event.eventType) || event.date < input.from || event.date > input.to) continue;
    events[event.date] = [...(events[event.date] ?? []), event].sort((a, b) => (a.startTime ?? "99").localeCompare(b.startTime ?? "99"));
    counts.liveEvents += 1;
  }
  return { days, rows, events, counts, dueSoon, holidays };
}
