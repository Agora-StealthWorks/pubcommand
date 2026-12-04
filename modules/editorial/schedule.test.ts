import { describe, expect, it } from "vitest";
import { isDay } from "./dates";
import { buildPlanner, isLiveEventType, slotStatusOf, weekStart, type PlannerIssue } from "./planner";
import {
  emptySchedule,
  frequencyLabel,
  nextSendDays,
  parseSchedule,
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

describe("the editorial planner", () => {
  const td = { id: "p-td", code: "TD", name: "Trade of the Day", color: "#c4320a", schedule: sched({ kind: "weekdays", holidays: "skip" }) };
  const wnm = { id: "p-wnm", code: "WNM", name: "Weekly Market Notes", color: "#1d4ed8", schedule: sched({ kind: "weekly", days: [2], holidays: "next" }) };
  const tpu = { id: "p-tpu", code: "TPU", name: "The Pinnacle Update", color: "#333", schedule: sched({ kind: "monthly", monthly: { mode: "nth", nth: 2, weekday: 3 }, holidays: "next", aheadWeeks: 8 }) };
  const issue = (over: Partial<PlannerIssue>): PlannerIssue => ({ id: Math.random().toString(36), publicationCode: "TD", mailDate: "2027-01-13", title: "x", status: "Planned", issueType: null, writer: null, subject: null, ...over });

  it("matches issues to slots, shows extras and open slots, applies skips and holidays", () => {
    const planner = buildPlanner({
      publications: [td, wnm, tpu],
      issues: [
        issue({ mailDate: "2027-01-11", status: "Sent" }),
        issue({ mailDate: "2027-01-13", status: "Scheduled" }),
        issue({ mailDate: "2027-01-13", status: "Drafting", issueType: "Bonus" }),
        issue({ publicationCode: "WNM", mailDate: "2027-01-12", status: "Scheduled" }),
      ],
      skips: [{ id: "s1", publicationId: "p-td", date: "2027-01-20", reason: "Team offsite" }],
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
    expect(tdRow.cells["2027-01-14"]).toEqual([{ kind: "open", past: false, beyondHorizon: false }]);
    expect(tdRow.cells["2027-01-18"]).toEqual([{ kind: "holiday", holiday: "Martin Luther King Jr. Day" }]);
    expect(tdRow.cells["2027-01-20"]).toEqual([expect.objectContaining({ kind: "skipped" })]);
    expect(planner.counts).toMatchObject({ slots: 9 + 2 + 1, published: 1, ready: 2, assigned: 1, extra: 1, skipped: 1, holidaySkipped: 1, liveEvents: 1 });
    // TD: 10 weekdays − the holiday = 9 slots: 11th and 13th filled, 20th skipped, 6 open (today included).
    expect(planner.counts.unplanned).toBe(6 + 1 /* WNM 19th */ + 1 /* TPU 13th */);
    expect(planner.events["2027-01-12"]).toHaveLength(1);
    expect(planner.holidays).toEqual({ "2027-01-18": "Martin Luther King Jr. Day" });
    expect(planner.dueSoon.map((d) => d.publication.code)).toEqual(["TD", "WNM", "TPU"]);
  });

  it("shows the next date when the range has no send, and keeps unscheduled publications with issues", () => {
    const loose = { id: "p-x", code: "X", name: "Alerts", color: "#000", schedule: null };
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
    const planner = buildPlanner({ publications: [{ ...td, schedule: sched({ kind: "weekdays", holidays: "skip", aheadWeeks: 1 }) }], issues: [], skips: [], from: "2027-01-04", to: "2027-01-22", today: "2027-01-06" });
    const cells = planner.rows[0]!.cells;
    expect(cells["2027-01-05"]).toEqual([{ kind: "open", past: true, beyondHorizon: false }]);
    expect(cells["2027-01-12"]).toEqual([{ kind: "open", past: false, beyondHorizon: false }]);
    expect(cells["2027-01-13"]).toEqual([{ kind: "open", past: false, beyondHorizon: true }]);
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
