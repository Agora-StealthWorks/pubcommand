/**
 * The Editorial planner (Calendar → Planner): the slots each publication's publishing schedules imply, one
 * schedule per category (Issue, Update, Livestream), matched to the real calendar items (calendar_issues, by
 * publication code, mail date and category) and to the dates someone skipped (editorial_schedule_skips, per
 * category). Pure: the page loads the rows, this lays them out.
 *
 * A day can hold several items of one category for one publication (a regular issue and a bonus). A category's
 * slots on a day are filled only by that day's items of the same category, in order; items beyond the slots
 * show as extra entries; slots left over show as open ("unplanned").
 *
 * A schedule planned "Indefinite" (aheadWeeks null) is a rolling window that never ends: its slots show like any
 * other schedule's, up to its window (ROLLING_WINDOW in schedule.ts, e.g. two weeks for a daily letter); slots past
 * the window show as beyond the horizon, the same as past the plan-ahead weeks.
 */
import { addDays, mondayOf } from "./dates";
import { ITEM_CATEGORIES, type ItemCategory } from "./categories";
import { hasSlots, horizonEnd, nextSendDays, scheduledDays, type HolidayOf, type PublishingSchedules, type ScheduledDay } from "./schedule";
import { marketHoliday } from "@pubcommand/market/holidays";

export type SlotStatus = "unplanned" | "assigned" | "ready" | "published";

export const SLOT_STATUS_LABELS: Record<SlotStatus, string> = {
  unplanned: "Unplanned",
  assigned: "Assigned",
  ready: "Ready",
  published: "Published",
};

/**
 * The issue's status in the planner: Sent → published, Scheduled → ready, anything else → assigned. An item the
 * schedule feed put there that nobody has touched yet (`fromScheduleUntouched`) is still unplanned: the slot shows as
 * open, so the Editorial Calendar keeps showing what needs planning.
 */
export function slotStatusOf(issueStatus: string | null | undefined, fromScheduleUntouched = false): SlotStatus {
  if (fromScheduleUntouched) return "unplanned";
  const s = (issueStatus ?? "").trim().toLowerCase();
  if (s === "sent" || s === "published" || s === "mailed") return "published";
  if (s === "scheduled" || s === "ready" || s === "approved") return "ready";
  return "assigned";
}

/** The planner shows this many weeks at a time. */
export const RANGE_WEEKS = [1, 2, 4, 8] as const;

/** The title an issue gets when it is planned before anyone picks a topic. */
export const TOPIC_TBD = "Topic TBD";

export type PlannerPublication = { id: string; code: string; name: string; color: string; schedules: PublishingSchedules };
export type PlannerIssue = {
  id: string;
  publicationCode: string;
  mailDate: string;
  title: string;
  status: string;
  category: ItemCategory;
  writer: string | null;
  subject: string | null;
  /** Put there by the schedule feed and nobody has changed it yet (schedule_publication_id set, schedule_touched_at null). */
  fromScheduleUntouched?: boolean;
};
export type PlannerSkip = { id: string; publicationId: string; category: ItemCategory; date: string; reason: string | null };
export type PlannerEvent = { id: string; name: string; eventType: string | null; date: string; startTime: string | null };

export type PlannerEntry =
  /** status "unplanned": a schedule item nobody has touched yet; the slot still needs planning (open it to fill it in). */
  | { kind: "issue"; issue: PlannerIssue; status: SlotStatus; extra: boolean; past?: boolean }
  | { kind: "open"; category: ItemCategory; past: boolean; beyondHorizon: boolean; movedFrom?: string }
  | { kind: "skipped"; skip: PlannerSkip }
  | { kind: "holiday"; category: ItemCategory; holiday: string; movedTo?: string };

export type PlannerRow = {
  publication: PlannerPublication;
  /** day → entries, only for days that have any. Within a day: Issue, then Update, then Livestream. */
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

/** The Monday on or before a day (`mondayOf` in dates.ts). */
export const weekStart = mondayOf;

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
    const key = `${issue.publicationCode}|${issue.mailDate}|${issue.category}`;
    issuesByKey.set(key, [...(issuesByKey.get(key) ?? []), issue]);
  }
  const skipByKey = new Map(input.skips.map((s) => [`${s.publicationId}|${s.date}|${s.category}`, s]));

  const rows: PlannerRow[] = [];
  for (const publication of input.publications) {
    const plans = ITEM_CATEGORIES.map((category) => {
      const own = publication.schedules[category];
      const schedule = hasSlots(own) ? own : null;
      const scheduled = schedule ? scheduledDays(schedule, input.from, input.to, holidayOf) : [];
      const slotsOn = new Map<string, { movedFrom?: string }[]>();
      for (const d of scheduled) {
        if (d.kind === "send") slotsOn.set(d.date, [...(slotsOn.get(d.date) ?? []), d.movedFrom ? { movedFrom: d.movedFrom } : {}]);
      }
      return { category, schedule, scheduled, slotsOn, horizon: schedule ? horizonEnd(schedule, input.today) : input.to };
    });
    const cells: Record<string, PlannerEntry[]> = {};
    const add = (day: string, entry: PlannerEntry) => {
      cells[day] = [...(cells[day] ?? []), entry];
    };
    const soon: string[] = [];
    for (const day of days) {
      for (const { category, scheduled, slotsOn, horizon } of plans) {
        const slots = slotsOn.get(day) ?? [];
        const issues = issuesByKey.get(`${publication.code}|${day}|${category}`) ?? [];
        const skip = skipByKey.get(`${publication.id}|${day}|${category}`);
        const marker = scheduled.find((d): d is Exclude<ScheduledDay, { kind: "send" }> => d.date === day && d.kind !== "send");
        issues.forEach((issue, i) => {
          const status = slotStatusOf(issue.status, issue.fromScheduleUntouched);
          const extra = i >= slots.length;
          const past = day < input.today;
          add(day, { kind: "issue", issue, status, extra, ...(status === "unplanned" ? { past } : {}) });
          // An untouched schedule item counts like an open slot: unplanned (not past), and due soon.
          if (status !== "unplanned") counts[status] += 1;
          else if (!past) {
            counts.unplanned += 1;
            if (day <= soonEnd) soon.push(day);
          }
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
            add(day, { kind: "open", category, past, beyondHorizon, ...(slot.movedFrom ? { movedFrom: slot.movedFrom } : {}) });
            if (!past) counts.unplanned += 1;
            if (!past && day <= soonEnd) soon.push(day);
          }
        }
        if (marker && !issues.length) {
          add(day, marker.kind === "holiday-moved" ? { kind: "holiday", category, holiday: marker.holiday, movedTo: marker.movedTo } : { kind: "holiday", category, holiday: marker.holiday });
          if (marker.kind === "holiday-skipped") counts.holidaySkipped += 1;
        }
      }
    }
    const scheduledAny = plans.some((p) => p.schedule);
    const showsAny = Object.keys(cells).length > 0;
    if (!scheduledAny && !showsAny) continue;
    const anySend = plans.some((p) => p.scheduled.some((d) => d.kind === "send"));
    const next = anySend
      ? null
      : (plans
          .map((p) => (p.schedule ? (nextSendDays(p.schedule, addDays(input.to, 1), 1, holidayOf)[0] ?? null) : null))
          .filter((d): d is string => Boolean(d))
          .sort()[0] ?? null);
    rows.push({ publication, cells, nextDate: next });
    if (soon.length) dueSoon.push({ publication, dates: soon.sort() });
  }

  const events: Record<string, PlannerEvent[]> = {};
  for (const event of input.events ?? []) {
    if (!isLiveEventType(event.eventType) || event.date < input.from || event.date > input.to) continue;
    events[event.date] = [...(events[event.date] ?? []), event].sort((a, b) => (a.startTime ?? "99").localeCompare(b.startTime ?? "99"));
    counts.liveEvents += 1;
  }
  return { days, rows, events, counts, dueSoon, holidays };
}
