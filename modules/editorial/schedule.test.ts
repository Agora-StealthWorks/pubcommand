import { describe, expect, it } from "vitest";
import { ITEM_CATEGORIES, itemCategoryOf, parseItemCategory, quickAddKind } from "./categories";
import { isDay } from "./dates";
import { buildPlanner, isLiveEventType, slotStatusOf, weekStart, type PlannerIssue, type PlannerPublication } from "./planner";
import {
  aheadLabel,
  anySlots,
  emptySchedule,
  emptySchedules,
  frequencyLabel,
  horizonEnd,
  nextSendDays,
  parseSchedule,
  parseSchedules,
  schedulesJson,
  schedulesWords,
  scheduleFromForm,
  scheduleSummary,
  scheduleWords,
  scheduledDays,
  sendTimeLabel,
  type PublishingSchedule,
} from "./schedule";

function form(values: Record<string, string | string[]>) {
  return {
    get: (k: string) => {
      const v = values[k];
      return Array.isArray(v) ? (v[0] ?? null) : (v ?? null);
    },
    getAll: (k: string) => {
      const v = values[k];
      return Array.isArray(v) ? v : v === undefined ? [] : [v];
    },
  };
}

const sched = (over: Partial<PublishingSchedule>): PublishingSchedule => ({ ...emptySchedule(over.kind ?? "weekdays"), ...over });
const sends = (s: PublishingSchedule, from: string, to: string) => scheduledDays(s, from, to).filter((d) => d.kind === "send").map((d) => d.date);

describe("publishing schedules", () => {
  it("weekdays: five slots a week, skipping market holidays", () => {
    // Week of Jan 18, 2027: Monday is Martin Luther King Jr. Day.
    const s = sched({ kind: "weekdays", holidays: "skip" });
    expect(sends(s, "2027-01-11", "2027-01-17")).toEqual(["2027-01-11", "2027-01-12", "2027-01-13", "2027-01-14", "2027-01-15"]);
    const week = scheduledDays(s, "2027-01-18", "2027-01-24");
    expect(week[0]).toEqual({ date: "2027-01-18", kind: "holiday-skipped", holiday: "Martin Luther King Jr. Day" });
    expect(week.filter((d) => d.kind === "send")).toHaveLength(4);
  });

  it("move to next business day: drops the move when that day already sends", () => {
    const daily = sched({ kind: "weekdays", holidays: "next" });
    const week = scheduledDays(daily, "2027-01-18", "2027-01-22");
    expect(week.filter((d) => d.date === "2027-01-19" && d.kind === "send")).toHaveLength(1);
    expect(week[0]).toMatchObject({ kind: "holiday-skipped" });
    // A Monday-only letter moves to Tuesday.
    const monday = sched({ kind: "weekly", days: [1], holidays: "next" });
    expect(scheduledDays(monday, "2027-01-18", "2027-01-24")).toEqual([
      { date: "2027-01-18", kind: "holiday-moved", holiday: "Martin Luther King Jr. Day", movedTo: "2027-01-19" },
      { date: "2027-01-19", kind: "send", movedFrom: "2027-01-18", holiday: "Martin Luther King Jr. Day" },
    ]);
    // A holiday just before the range moves a send into it.
    expect(sends(monday, "2027-01-19", "2027-01-24")).toEqual(["2027-01-19"]);
    // Thanksgiving Thursday → Friday; Good Friday → Monday.
    expect(sends(sched({ kind: "weekly", days: [4], holidays: "next" }), "2027-11-22", "2027-11-28")).toEqual(["2027-11-26"]);
    expect(sends(sched({ kind: "weekly", days: [5], holidays: "next" }), "2027-03-22", "2027-03-31")).toEqual(["2027-03-29"]);
  });

  it("moves at the edge of a range: both weeks agree (Good Friday 2026)", () => {
    // Mon + Fri: Good Friday (Apr 3) would move to Monday Apr 6, which already sends, so it is dropped in both views.
    const monFri = sched({ kind: "weekly", days: [1, 5], holidays: "next" });
    expect(scheduledDays(monFri, "2026-03-30", "2026-04-05")).toEqual([
      { date: "2026-03-30", kind: "send" },
      { date: "2026-04-03", kind: "holiday-skipped", holiday: "Good Friday" },
    ]);
    expect(scheduledDays(monFri, "2026-04-06", "2026-04-12")).toEqual([
      { date: "2026-04-06", kind: "send" },
      { date: "2026-04-10", kind: "send" },
    ]);
    // Friday only: the move to Monday shows in the next week, and the "moved to" label in the first week is true.
    const friday = sched({ kind: "weekly", days: [5], holidays: "next" });
    expect(scheduledDays(friday, "2026-03-30", "2026-04-05")).toEqual([{ date: "2026-04-03", kind: "holiday-moved", holiday: "Good Friday", movedTo: "2026-04-06" }]);
    expect(scheduledDays(friday, "2026-04-06", "2026-04-12")).toEqual([
      { date: "2026-04-06", kind: "send", movedFrom: "2026-04-03", holiday: "Good Friday" },
      { date: "2026-04-10", kind: "send" },
    ]);
  });

  it("refuses impossible dates", () => {
    expect(isDay("2026-02-30")).toBe(false);
    expect(isDay("2026-13-01")).toBe(false);
    expect(isDay("2028-02-29")).toBe(true);
    expect(scheduleFromForm(form({ kind: "custom", dates: "2026-02-30", aheadWeeks: "2" }))).toMatchObject({ ok: false });
  });

  it("publish anyway keeps holidays", () => {
    expect(sends(sched({ kind: "weekdays", holidays: "keep" }), "2027-01-18", "2027-01-18")).toEqual(["2027-01-18"]);
  });

  it("monthly on the nth weekday, the last weekday, or a day of the month", () => {
    const second = sched({ kind: "monthly", monthly: { mode: "nth", nth: 2, weekday: 3 }, holidays: "next" });
    expect(nextSendDays(second, "2027-01-01", 4)).toEqual(["2027-01-13", "2027-02-10", "2027-03-10", "2027-04-14"]);
    const last = sched({ kind: "monthly", monthly: { mode: "nth", nth: -1, weekday: 1 }, holidays: "keep" });
    expect(nextSendDays(last, "2027-05-01", 2)).toEqual(["2027-05-31", "2027-06-28"]);
    const day31 = sched({ kind: "monthly", monthly: { mode: "day", day: 31 }, holidays: "keep" });
    expect(nextSendDays(day31, "2027-01-01", 3)).toEqual(["2027-01-31", "2027-02-28", "2027-03-31"]);
  });

  it("custom dates, start and end dates", () => {
    const custom = sched({ kind: "custom", dates: ["2027-02-01", "2027-03-01"], holidays: "keep" });
    expect(sends(custom, "2027-01-01", "2027-12-31")).toEqual(["2027-02-01", "2027-03-01"]);
    const bounded = sched({ kind: "weekly", days: [2], startsOn: "2027-01-10", endsOn: "2027-01-20", holidays: "keep" });
    expect(sends(bounded, "2027-01-01", "2027-02-28")).toEqual(["2027-01-12", "2027-01-19"]);
  });

  it("is safe across daylight-saving changes (days, not clock times)", () => {
    // US clocks change on Sunday Mar 14 and Nov 7, 2027.
    const s = sched({ kind: "weekdays", holidays: "skip", sendTime: "07:00" });
    expect(sends(s, "2027-03-08", "2027-03-19")).toHaveLength(10);
    expect(sends(s, "2027-11-01", "2027-11-12")).toHaveLength(10);
    expect(sends(sched({ kind: "weekly", days: [0], holidays: "keep" }), "2027-03-14", "2027-03-14")).toEqual(["2027-03-14"]);
  });

  it("reads the editor's form and rejects bad input", () => {
    const ok = scheduleFromForm(form({ kind: "weekly", days: ["4", "2"], holidays: "next", sendTime: "10:00", timeZone: "America/New_York", aheadWeeks: "4" }));
    expect(ok).toMatchObject({ ok: true, schedule: { kind: "weekly", days: [2, 4], holidays: "next", sendTime: "10:00", aheadWeeks: 4 } });
    expect(scheduleFromForm(form({ kind: "weekly", aheadWeeks: "4" }))).toMatchObject({ ok: false });
    expect(scheduleFromForm(form({ kind: "custom", dates: "2027-01-05\nnot-a-date", aheadWeeks: "2" }))).toMatchObject({ ok: false });
    expect(scheduleFromForm(form({ kind: "weekdays", aheadWeeks: "99" }))).toMatchObject({ ok: false });
    expect(scheduleFromForm(form({ kind: "weekdays", aheadWeeks: "2", startsOn: "2027-02-01", endsOn: "2027-01-01" }))).toMatchObject({ ok: false });
    const monthly = scheduleFromForm(form({ kind: "monthly", monthlyMode: "nth", nth: "2", monthWeekday: "3", aheadWeeks: "8" }));
    expect(monthly).toMatchObject({ ok: true, schedule: { monthly: { mode: "nth", nth: 2, weekday: 3 } } });
  });

  it("parses stored JSON tolerantly", () => {
    expect(parseSchedule(null)).toBeNull();
    expect(parseSchedule({ kind: "nope" })).toBeNull();
    expect(parseSchedule({ kind: "weekly", days: [9, 2, "4"], aheadWeeks: 500 })).toMatchObject({ days: [2, 4], aheadWeeks: 4, holidays: "next" });
  });

  it("labels: frequency word, summary and send time", () => {
    expect(frequencyLabel(sched({ kind: "weekdays" }))).toBe("Weekdays");
    expect(frequencyLabel(sched({ kind: "weekly", days: [2] }))).toBe("Weekly");
    expect(frequencyLabel(sched({ kind: "weekly", days: [1, 2, 3, 4, 5] }))).toBe("Weekdays");
    expect(frequencyLabel(sched({ kind: "weekly", days: [1, 3] }))).toBe("Several times a week");
    expect(frequencyLabel(sched({ kind: "none" }))).toBeNull();
    expect(scheduleSummary(sched({ kind: "monthly", monthly: { mode: "nth", nth: 2, weekday: 3 } }))).toBe("Monthly · 2nd Wednesday");
    expect(scheduleSummary(sched({ kind: "weekly", days: [4] }))).toBe("Every Thursday");
    expect(sendTimeLabel({ sendTime: "16:00", timeZone: "America/New_York" })).toBe("4:00 p.m. ET");
    expect(sendTimeLabel({ sendTime: null, timeZone: "UTC" })).toBe("");
  });
});

describe("schedule words (Settings → Calendar)", () => {
  it("says each schedule in plain words", () => {
    expect(scheduleWords(sched({ kind: "weekdays" }))).toBe("Weekdays");
    expect(scheduleWords(sched({ kind: "weekly", days: [1, 2, 3, 4, 5] }))).toBe("Weekdays");
    expect(scheduleWords(sched({ kind: "weekly", days: [2] }))).toBe("Weekly on Tuesday");
    expect(scheduleWords(sched({ kind: "weekly", days: [2, 4] }))).toBe("Tue & Thu");
    expect(scheduleWords(sched({ kind: "weekly", days: [1, 3, 5] }))).toBe("Mon, Wed & Fri");
    expect(scheduleWords(sched({ kind: "weekly", days: [0, 1, 2, 3, 4, 5, 6] }))).toBe("Every day");
    expect(scheduleWords(sched({ kind: "monthly", monthly: { mode: "nth", nth: 2, weekday: 3 } }))).toBe("Monthly on the 2nd Wednesday");
    expect(scheduleWords(sched({ kind: "monthly", monthly: { mode: "nth", nth: -1, weekday: 5 } }))).toBe("Monthly on the last Friday");
    expect(scheduleWords(sched({ kind: "monthly", monthly: { mode: "day", day: 15 } }))).toBe("Monthly on day 15");
    expect(scheduleWords(sched({ kind: "custom", dates: ["2027-01-04", "2027-02-01"] }))).toBe("2 set dates");
    expect(scheduleWords(sched({ kind: "none" }))).toBe("No schedule");
    expect(scheduleWords(null)).toBe("No schedule");
  });
});

describe("every day and every other week", () => {
  it("daily covers all seven days, weekends included, and publishes on holidays by default", () => {
    const daily = sched({ kind: "daily" });
    expect(daily.holidays).toBe("keep");
    // Sat Dec 19 – Sun Dec 27, 2026, Christmas (Fri Dec 25) included.
    expect(sends(daily, "2026-12-19", "2026-12-27")).toEqual(["2026-12-19", "2026-12-20", "2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27"]);
    expect(scheduledDays(sched({ kind: "daily", holidays: "skip" }), "2026-12-24", "2026-12-26")).toEqual([
      { date: "2026-12-24", kind: "send" },
      expect.objectContaining({ date: "2026-12-25", kind: "holiday-skipped" }),
      { date: "2026-12-26", kind: "send" },
    ]);
    // "Move to next business day": Monday already sends, so the holiday's send is dropped (no double issue).
    expect(sends(sched({ kind: "daily", holidays: "next" }), "2026-12-24", "2026-12-28")).toEqual(["2026-12-24", "2026-12-26", "2026-12-27", "2026-12-28"]);
  });

  it("biweekly sends every second week from the week of its first week, across months and years, never before it", () => {
    // First week: Mon Dec 14, 2026 (a Wednesday was picked; its week counts).
    const tuesdays = sched({ kind: "biweekly", days: [2], startsOn: "2026-12-14" });
    expect(sends(tuesdays, "2026-11-01", "2027-02-28")).toEqual(["2026-12-15", "2026-12-29", "2027-01-12", "2027-01-26", "2027-02-09", "2027-02-23"]);
    expect(sends(tuesdays, "2026-11-01", "2026-12-13")).toEqual([]);
    // Any range gives the same weeks.
    expect(sends(tuesdays, "2027-01-20", "2027-02-10")).toEqual(["2027-01-26", "2027-02-09"]);
    // A stored biweekly schedule with no first week has no slots.
    expect(sends(sched({ kind: "biweekly", days: [2], startsOn: null }), "2026-12-01", "2027-01-31")).toEqual([]);
  });

  it("biweekly holiday rules: Fri Jan 1, 2027 skips, moves to Monday, or publishes", () => {
    const base = { kind: "biweekly" as const, days: [4, 5], startsOn: "2026-12-28" };
    expect(sends(sched({ ...base }), "2026-12-28", "2027-01-31")).toEqual(["2026-12-31", "2027-01-04", "2027-01-14", "2027-01-15", "2027-01-28", "2027-01-29"]);
    expect(sends(sched({ ...base, holidays: "skip" }), "2026-12-28", "2027-01-17")).toEqual(["2026-12-31", "2027-01-14", "2027-01-15"]);
    expect(sends(sched({ ...base, holidays: "keep" }), "2026-12-28", "2027-01-17")).toEqual(["2026-12-31", "2027-01-01", "2027-01-14", "2027-01-15"]);
  });

  it("the form: daily needs no days; biweekly needs days and defaults its first week to this week's Monday", () => {
    const daily = scheduleFromForm(form({ kind: "daily", aheadWeeks: "2" }));
    expect(daily).toMatchObject({ ok: true, schedule: { kind: "daily", days: [], holidays: "keep" } });
    expect(scheduleFromForm(form({ kind: "biweekly", aheadWeeks: "6" }), "2026-12-17")).toMatchObject({ ok: false, error: expect.stringMatching(/day of the week/) });
    expect(scheduleFromForm(form({ kind: "biweekly", days: ["2"], aheadWeeks: "6" }), "2026-12-17")).toMatchObject({ ok: true, schedule: { kind: "biweekly", days: [2], startsOn: "2026-12-14", aheadWeeks: 6, holidays: "next" } });
    expect(scheduleFromForm(form({ kind: "biweekly", days: ["2"], aheadWeeks: "6", startsOn: "2027-01-06" }), "2026-12-17")).toMatchObject({ ok: true, schedule: { startsOn: "2027-01-04" } });
    expect(emptySchedule("biweekly").aheadWeeks).toBe(6);
    // Stored and read back.
    const stored = scheduleFromForm(form({ kind: "biweekly", days: ["2", "4"], aheadWeeks: "6" }), "2026-12-17");
    expect(stored.ok && parseSchedule(JSON.parse(JSON.stringify(stored.schedule)))).toMatchObject({ kind: "biweekly", days: [2, 4], startsOn: "2026-12-14" });
  });

  it("says them in plain words", () => {
    expect(scheduleWords(sched({ kind: "daily" }))).toBe("Every day");
    expect(scheduleSummary(sched({ kind: "daily" }))).toBe("Every day");
    expect(frequencyLabel(sched({ kind: "daily" }))).toBe("Daily");
    const one = sched({ kind: "biweekly", days: [2], startsOn: "2026-12-14" });
    const two = sched({ kind: "biweekly", days: [2, 4], startsOn: "2026-12-14" });
    expect(scheduleWords(one)).toBe("Every other Tuesday");
    expect(scheduleSummary(one)).toBe("Every other Tuesday");
    expect(scheduleWords(two)).toBe("Every other week on Tue, Thu");
    expect(frequencyLabel(two)).toBe("Every other week");
    expect(schedulesWords({ issue: one, update: sched({ kind: "daily" }), livestream: null })).toBe("Every other Tuesday · Updates: Every day");
  });
});

describe("schedule categories (Issue, Update, Livestream)", () => {
  it("parses one schedule per category; an old single schedule is the Issue schedule", () => {
    expect(parseSchedules(null)).toEqual({ issue: null, update: null, livestream: null });
    expect(parseSchedules({ kind: "weekly", days: [2] })).toMatchObject({ issue: { kind: "weekly", days: [2] }, update: null, livestream: null });
    const all = parseSchedules({ issue: { kind: "weekdays" }, update: { kind: "weekly", days: [3] }, livestream: { kind: "nope" } });
    expect(all).toMatchObject({ issue: { kind: "weekdays" }, update: { kind: "weekly", days: [3] }, livestream: null });
    expect(schedulesJson(all)).toEqual({ issue: all.issue, update: all.update });
    expect(schedulesJson(emptySchedules())).toBeNull();
    expect(anySlots(all)).toBe(true);
    expect(anySlots({ ...emptySchedules(), issue: sched({ kind: "none" }) })).toBe(false);
  });

  it("says every category in plain words, Issue first", () => {
    const all = { issue: sched({ kind: "weekly", days: [2] }), update: sched({ kind: "weekdays" }), livestream: sched({ kind: "monthly", monthly: { mode: "nth", nth: 1, weekday: 1 } }) };
    expect(schedulesWords(all)).toBe("Weekly on Tuesday · Updates: Weekdays · Livestreams: Monthly on the 1st Monday");
    expect(schedulesWords({ ...all, issue: null })).toBe("Updates: Weekdays · Livestreams: Monthly on the 1st Monday");
    expect(schedulesWords(emptySchedules())).toBe("No schedule");
  });

  it("reads categories from keys and labels; anything else is an Issue", () => {
    expect(parseItemCategory("Update")).toBe("update");
    expect(parseItemCategory("Live stream")).toBe("livestream");
    expect(parseItemCategory("Bonus")).toBeNull();
    expect(itemCategoryOf(null)).toBe("issue");
    expect(itemCategoryOf("livestream")).toBe("livestream");
    expect(ITEM_CATEGORIES).toEqual(["issue", "update", "livestream"]);
  });
});

describe("the editorial planner", () => {
  const pub = (id: string, code: string, name: string, issueSchedule: PublishingSchedule | null, others: Partial<PlannerPublication["schedules"]> = {}): PlannerPublication => ({
    id,
    code,
    name,
    color: "#333",
    schedules: { ...emptySchedules(), issue: issueSchedule, ...others },
  });
  const td = pub("p-td", "TD", "Trade of the Day", sched({ kind: "weekdays", holidays: "skip" }));
  const wnm = pub("p-wnm", "WNM", "Weekly Market Notes", sched({ kind: "weekly", days: [2], holidays: "next" }));
  const tpu = pub("p-tpu", "TPU", "The Pinnacle Update", sched({ kind: "monthly", monthly: { mode: "nth", nth: 2, weekday: 3 }, holidays: "next", aheadWeeks: 8 }));
  const issue = (over: Partial<PlannerIssue>): PlannerIssue => ({ id: Math.random().toString(36), publicationCode: "TD", mailDate: "2027-01-13", title: "x", status: "Planned", category: "issue", writer: null, subject: null, ...over });

  it("matches issues to slots, shows extras and open slots, applies skips and holidays", () => {
    const planner = buildPlanner({
      publications: [td, wnm, tpu],
      issues: [
        issue({ mailDate: "2027-01-11", status: "Sent" }),
        issue({ mailDate: "2027-01-13", status: "Scheduled" }),
        issue({ mailDate: "2027-01-13", status: "Drafting" }),
        issue({ publicationCode: "WNM", mailDate: "2027-01-12", status: "Scheduled" }),
      ],
      skips: [{ id: "s1", publicationId: "p-td", category: "issue", date: "2027-01-20", reason: "Team offsite" }],
      events: [
        { id: "e1", name: "Live trading session", eventType: "Editorial event", date: "2027-01-12", startTime: "13:00" },
        { id: "e2", name: "Sales webinar", eventType: "Sales event", date: "2027-01-12", startTime: null },
      ],
      from: "2027-01-11",
      to: "2027-01-22",
      today: "2027-01-12",
    });
    const tdRow = planner.rows.find((r) => r.publication.code === "TD")!;
    expect(tdRow.cells["2027-01-11"]).toEqual([expect.objectContaining({ kind: "issue", status: "published", extra: false })]);
    expect(tdRow.cells["2027-01-13"]!.map((e) => (e.kind === "issue" ? `${e.status}:${e.extra}` : e.kind))).toEqual(["ready:false", "assigned:true"]);
    expect(tdRow.cells["2027-01-14"]).toEqual([{ kind: "open", category: "issue", past: false, beyondHorizon: false }]);
    expect(tdRow.cells["2027-01-18"]).toEqual([{ kind: "holiday", category: "issue", holiday: "Martin Luther King Jr. Day" }]);
    expect(tdRow.cells["2027-01-20"]).toEqual([expect.objectContaining({ kind: "skipped" })]);
    expect(planner.counts).toMatchObject({ slots: 9 + 2 + 1, published: 1, ready: 2, assigned: 1, extra: 1, skipped: 1, holidaySkipped: 1, liveEvents: 1 });
    // TD: 10 weekdays − the holiday = 9 slots: 11th and 13th filled, 20th skipped, 6 open (today included).
    expect(planner.counts.unplanned).toBe(6 + 1 /* WNM 19th */ + 1 /* TPU 13th */);
    expect(planner.events["2027-01-12"]).toHaveLength(1);
    expect(planner.holidays).toEqual({ "2027-01-18": "Martin Luther King Jr. Day" });
    expect(planner.dueSoon.map((d) => d.publication.code)).toEqual(["TD", "WNM", "TPU"]);
  });

  it("shows the next date when the range has no send, and keeps unscheduled publications with issues", () => {
    const loose = pub("p-x", "X", "Alerts", null);
    const planner = buildPlanner({
      publications: [tpu, loose, { ...loose, id: "p-y", code: "Y" }],
      issues: [issue({ publicationCode: "X", mailDate: "2027-01-19" })],
      skips: [],
      from: "2027-01-18",
      to: "2027-01-22",
      today: "2027-01-18",
    });
    expect(planner.rows.map((r) => r.publication.code)).toEqual(["TPU", "X"]);
    expect(planner.rows[0]!.nextDate).toBe("2027-02-10");
    expect(planner.rows[1]!.cells["2027-01-19"]).toEqual([expect.objectContaining({ kind: "issue", extra: true })]);
  });

  it("marks past open slots and slots beyond the plan-ahead window", () => {
    const planner = buildPlanner({ publications: [pub("p-td", "TD", "Trade of the Day", sched({ kind: "weekdays", holidays: "skip", aheadWeeks: 1 }))], issues: [], skips: [], from: "2027-01-04", to: "2027-01-22", today: "2027-01-06" });
    const cells = planner.rows[0]!.cells;
    expect(cells["2027-01-05"]).toEqual([{ kind: "open", category: "issue", past: true, beyondHorizon: false }]);
    expect(cells["2027-01-12"]).toEqual([{ kind: "open", category: "issue", past: false, beyondHorizon: false }]);
    expect(cells["2027-01-13"]).toEqual([{ kind: "open", category: "issue", past: false, beyondHorizon: true }]);
  });

  it("computes slots per category: a slot is filled only by an item of its category, skips are per category", () => {
    // Weekly issue on Tuesday, updates every weekday, a livestream on the 1st Monday (Jan 4; Feb 1).
    const pa = pub("p-pa", "PA", "Profit Alerts", sched({ kind: "weekly", days: [2], holidays: "next" }), {
      update: sched({ kind: "weekdays", holidays: "skip" }),
      livestream: sched({ kind: "monthly", monthly: { mode: "nth", nth: 1, weekday: 1 }, holidays: "keep" }),
    });
    const planner = buildPlanner({
      publications: [pa],
      issues: [
        // An update on Tuesday fills the update slot, not the issue slot.
        issue({ publicationCode: "PA", mailDate: "2027-01-05", category: "update", status: "Scheduled" }),
        // A livestream on a day with no livestream slot is extra; the issue and update slots that day stay open.
        issue({ publicationCode: "PA", mailDate: "2027-01-06", category: "livestream" }),
      ],
      skips: [{ id: "s-up", publicationId: "p-pa", category: "update", date: "2027-01-07", reason: null }],
      from: "2027-01-04",
      to: "2027-01-08",
      today: "2027-01-04",
    });
    const cells = planner.rows[0]!.cells;
    const show = (day: string) => (cells[day] ?? []).map((e) => (e.kind === "issue" ? `${e.issue.category}:${e.extra ? "extra" : e.status}` : e.kind === "open" ? `open:${e.category}` : e.kind === "skipped" ? `skipped:${e.skip.category}` : `${e.kind}:${e.category}`));
    expect(show("2027-01-04")).toEqual(["open:update", "open:livestream"]);
    expect(show("2027-01-05")).toEqual(["open:issue", "update:ready"]);
    expect(show("2027-01-06")).toEqual(["open:update", "livestream:extra"]);
    // The update skip leaves the issue schedule alone (no issue slot on Thursday anyway) and only skips the update.
    expect(show("2027-01-07")).toEqual(["skipped:update"]);
    expect(show("2027-01-08")).toEqual(["open:update"]);
    expect(planner.counts).toMatchObject({ slots: 1 + 5 + 1, ready: 1, assigned: 1, extra: 1, skipped: 1, unplanned: 1 + 3 + 1 });
    // An issue skip on the Tuesday does not touch the update slot that day.
    const skipped = buildPlanner({ publications: [pa], issues: [], skips: [{ id: "s-is", publicationId: "p-pa", category: "issue", date: "2027-01-05", reason: null }], from: "2027-01-05", to: "2027-01-05", today: "2027-01-04" });
    expect(skipped.rows[0]!.cells["2027-01-05"]!.map((e) => e.kind + (e.kind === "open" ? `:${e.category}` : ""))).toEqual(["skipped", "open:update"]);
  });

  it("shows a publication that only has an Update schedule, with the next update when the range has none", () => {
    const up = pub("p-up", "UP", "Updates only", null, { update: sched({ kind: "monthly", monthly: { mode: "day", day: 20 }, holidays: "keep" }) });
    const planner = buildPlanner({ publications: [up], issues: [], skips: [], from: "2027-01-04", to: "2027-01-08", today: "2027-01-04" });
    expect(planner.rows).toHaveLength(1);
    expect(planner.rows[0]!.nextDate).toBe("2027-01-20");
  });

  it("helpers", () => {
    expect(slotStatusOf("Sent")).toBe("published");
    expect(slotStatusOf("Scheduled")).toBe("ready");
    expect(slotStatusOf("Idea")).toBe("assigned");
    expect(isLiveEventType("Paid fulfillment")).toBe(true);
    expect(isLiveEventType("Editorial event")).toBe(true);
    expect(isLiveEventType("Sales event")).toBe(false);
    expect(weekStart("2027-01-17")).toBe("2027-01-11");
    expect(weekStart("2027-01-11")).toBe("2027-01-11");
  });
});

describe("plan ahead: Indefinite (a rolling window that never ends)", () => {
  const rolling = sched({ kind: "weekly", days: [2], holidays: "next", aheadWeeks: null });
  const pub: PlannerPublication = { id: "p-r", code: "RL", name: "Rolling Letter", color: "#333", schedules: { ...emptySchedules(), issue: rolling } };
  const item = (mailDate: string): PlannerIssue => ({ id: `i-${mailDate}`, publicationCode: "RL", mailDate, title: "x", status: "Planned", category: "issue", writer: null, subject: null });
  const openDays = (p: ReturnType<typeof buildPlanner>, beyond = false) =>
    Object.entries(p.rows[0]?.cells ?? {})
      .filter(([, entries]) => entries.some((e) => e.kind === "open" && e.beyondHorizon === beyond))
      .map(([day]) => day);
  const plan = (over: Partial<Parameters<typeof buildPlanner>[0]>) => buildPlanner({ publications: [pub], issues: [], skips: [], from: "2027-01-11", to: "2027-02-07", today: "2027-01-12", ...over });

  it("is stored as aheadWeeks null, read back, and set from the form", () => {
    expect(scheduleFromForm(form({ kind: "weekly", days: ["2"], aheadWeeks: "indefinite" }))).toMatchObject({ ok: true, schedule: { aheadWeeks: null } });
    expect(parseSchedule(JSON.parse(JSON.stringify(rolling)))).toMatchObject({ aheadWeeks: null });
    expect(parseSchedule({ kind: "weekly", days: [2], aheadWeeks: 4 })).toMatchObject({ aheadWeeks: 4 });
    expect(parseSchedule({ kind: "weekly", days: [2] })).toMatchObject({ aheadWeeks: 4 });
  });

  it("shows every slot in its window, like any schedule (weekly: 6 weeks)", () => {
    const p = plan({});
    expect(openDays(p)).toEqual(["2027-01-12", "2027-01-19", "2027-01-26", "2027-02-02"]);
    expect(p.counts.unplanned).toBe(4);
    // Filled and skipped slots are not open.
    expect(openDays(plan({ issues: [item("2027-01-12")], skips: [{ id: "s", publicationId: "p-r", category: "issue", date: "2027-01-19", reason: null }] }))).toEqual(["2027-01-26", "2027-02-02"]);
    // Past the window: shown as open later, the same as past the plan-ahead weeks.
    expect(openDays(plan({ from: "2027-03-01", to: "2027-03-07" }), true)).toEqual(["2027-03-02"]);
  });

  it("an untouched schedule item still needs planning; once someone changes it, it is assigned", () => {
    const fed = (mailDate: string): PlannerIssue => ({ ...item(mailDate), status: "Planned", fromScheduleUntouched: true });
    expect(slotStatusOf("Planned", true)).toBe("unplanned");
    expect(slotStatusOf("Planned", false)).toBe("assigned");
    const p = plan({ issues: [fed("2027-01-12"), fed("2027-01-19"), item("2027-01-26")] });
    const cell = (d: string) => p.rows[0]!.cells[d]!;
    expect(cell("2027-01-12")).toEqual([expect.objectContaining({ kind: "issue", status: "unplanned" })]);
    expect(cell("2027-01-26")).toEqual([expect.objectContaining({ kind: "issue", status: "assigned" })]);
    // Two untouched items and one open slot (Feb 2) are unplanned; the touched one is assigned.
    expect(p.counts).toMatchObject({ unplanned: 3, assigned: 1 });
    expect(p.dueSoon[0]!.dates).toEqual(["2027-01-12", "2027-01-19"]);
  });

  it("never ends: the window moves with today", () => {
    expect(openDays(plan({ from: "2031-03-03", to: "2031-03-09", today: "2031-03-03" }))).toEqual(["2031-03-04"]);
  });

  it("reaches 2 weeks for daily and weekdays, 6 for weekly and every other week, 3 months for monthly, 6 for set dates", () => {
    const today = "2027-01-12";
    expect(horizonEnd(sched({ kind: "daily", aheadWeeks: null }), today)).toBe("2027-01-25");
    expect(horizonEnd(sched({ kind: "weekdays", aheadWeeks: null }), today)).toBe("2027-01-25");
    expect(horizonEnd(sched({ kind: "weekly", days: [2], aheadWeeks: null }), today)).toBe("2027-02-22");
    expect(horizonEnd(sched({ kind: "biweekly", days: [2], startsOn: "2027-01-11", aheadWeeks: null }), today)).toBe("2027-02-22");
    expect(horizonEnd(sched({ kind: "monthly", monthly: { mode: "day", day: 1 }, aheadWeeks: null }), today)).toBe("2027-04-11");
    expect(horizonEnd(sched({ kind: "custom", dates: ["2027-02-01"], aheadWeeks: null }), today)).toBe("2027-07-11");
    expect(horizonEnd(sched({ kind: "weekly", days: [2], aheadWeeks: 2 }), today)).toBe("2027-01-25");
    expect(horizonEnd(sched({ kind: "monthly", monthly: { mode: "day", day: 1 }, aheadWeeks: null }), "2027-11-30")).toBe("2028-02-28");
    expect(aheadLabel(sched({ kind: "weekdays", aheadWeeks: null }))).toBe("Indefinite (keeps going, always 2 weeks ahead)");
    expect(aheadLabel(sched({ kind: "monthly", monthly: { mode: "day", day: 1 }, aheadWeeks: null }))).toBe("Indefinite (keeps going, always 3 months ahead)");
  });

  it("ignores the old Add to Calendar switch in stored JSON", () => {
    expect(parseSchedule({ kind: "weekly", days: [2], addToCalendar: false })).not.toHaveProperty("addToCalendar");
  });
});

describe("quickAddKind (the List's quick add: events and promo launches only)", () => {
  it("creates a Promo Launch item, refuses issues, updates and livestreams, and makes anything else an event", () => {
    expect(quickAddKind("promo_launch")).toBe("promo_launch");
    expect(quickAddKind("Promo Launch")).toBe("promo_launch");
    for (const kind of ["issue", "update", "livestream", "Livestream"]) expect(quickAddKind(kind), kind).toBe("refused");
    expect(quickAddKind("event")).toBe("event");
    expect(quickAddKind("")).toBe("event");
    expect(quickAddKind(null)).toBe("event");
  });
});
