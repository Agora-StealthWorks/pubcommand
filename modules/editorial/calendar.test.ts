import { describe, expect, it } from "vitest";
import { analyticsHref, analyticsPeriod, bucketOf, bucketStart, chartDataFrom, chartRows, formatStat, niceTicks, rollup, statsRedirect, totals, type SendRow } from "./analytics";
import { averageScores, defaultDeadline, parseScore, toZonedInput, zipEntryNames, zonedToUtc } from "./cub";
import { addMonths, monthGrid } from "./dates";
import { manifest } from "./manifest";
import {
  cadenceChanged,
  datesForOccurrence,
  isFollowing,
  normalizeScope,
  occurrenceDays,
  planFollowingEdit,
  planOccurrences,
  seriesAction,
  sharedFields,
  windowOffsets,
} from "./recurrence";
import { eventFeedItem, filterFeed, issueFeedItem, stageOn, stageSpans, timelineBar, validateEventDates, weekSegments } from "./stages";
import { matchSendsToIssues, sendsByIssue, subjectScore, sumSends, type MailingSendRow } from "./stats";
import { normalizeWhatsWorking, whatsWorkingFacts, whatsWorkingPrompt, type WorkingSend } from "./whats-working";

describe("manifest", () => {
  it("is the Calendar on the editorial route", () => {
    expect(manifest.id).toBe("editorial");
    expect(manifest.slug).toBe("editorial");
    expect(manifest.name).toBe("Calendar");
    expect(manifest.nav[0]).toMatchObject({ href: "/editorial", permission: "editorial.read" });
  });
});

const ev = { marketingStart: "2026-11-01", eventDate: "2026-11-10", eventEnd: "2026-11-11", marketingEnd: "2026-11-15" };

describe("stages", () => {
  it("places each day in pre, event or post", () => {
    expect(stageOn(ev, "2026-10-31")).toBeNull();
    expect(stageOn(ev, "2026-11-01")).toBe("pre");
    expect(stageOn(ev, "2026-11-09")).toBe("pre");
    expect(stageOn(ev, "2026-11-10")).toBe("event");
    expect(stageOn(ev, "2026-11-11")).toBe("event");
    expect(stageOn(ev, "2026-11-12")).toBe("post");
    expect(stageOn(ev, "2026-11-15")).toBe("post");
    expect(stageOn(ev, "2026-11-16")).toBeNull();
  });

  it("builds contiguous spans and tolerates a missing end", () => {
    expect(stageSpans(ev)).toEqual([
      { stage: "pre", start: "2026-11-01", end: "2026-11-09" },
      { stage: "event", start: "2026-11-10", end: "2026-11-11" },
      { stage: "post", start: "2026-11-12", end: "2026-11-15" },
    ]);
    expect(stageSpans({ marketingStart: null, eventDate: "2026-11-10", eventEnd: null, marketingEnd: null })).toEqual([
      { stage: "event", start: "2026-11-10", end: "2026-11-10" },
    ]);
    expect(stageSpans({ marketingStart: "2026-11-01", eventDate: null, eventEnd: null, marketingEnd: null })).toEqual([]);
  });

  it("validates date order", () => {
    expect(validateEventDates(ev)).toEqual([]);
    expect(validateEventDates({ ...ev, eventEnd: "2026-11-09" })).toContain("The event end is before the event date.");
    expect(validateEventDates({ ...ev, marketingStart: "2026-11-12" })).toContain("Marketing starts after the event.");
    expect(validateEventDates({ ...ev, marketingEnd: "2026-11-10" })).toContain("Marketing ends before the event does.");
  });

  it("clips spans to a week row", () => {
    // Week of Sun Nov 8 – Sat Nov 14.
    expect(weekSegments(ev, "2026-11-08")).toEqual([
      { start: 0, end: 1, bar: "pre", continuesLeft: true, continuesRight: false },
      { start: 2, end: 3, bar: "event", continuesLeft: false, continuesRight: false },
      { start: 4, end: 6, bar: "post", continuesLeft: false, continuesRight: true },
    ]);
  });

  it("positions timeline bars", () => {
    expect(timelineBar("2026-11-01", "2026-11-10", "2026-11-01", "2026-11-30")).toEqual({ left: 0, width: (10 / 30) * 100 });
    expect(timelineBar("2026-10-01", "2026-10-02", "2026-11-01", "2026-11-30")).toBeNull();
  });

  it("filters and sorts the running list", () => {
    const items = [
      eventFeedItem({ ...ev, id: "e1", name: "Fall webinar", stage: "Scheduled", eventType: "Sales event", format: "Webinar", channels: ["Main room"], hosts: ["Ann"], offer: null, seriesId: null }),
      eventFeedItem({ marketingStart: null, eventDate: "2026-10-01", eventEnd: null, marketingEnd: null, id: "e2", name: "Old call", stage: "Recurring", eventType: null, format: null, channels: [], hosts: [], offer: null, seriesId: "s" }),
      issueFeedItem({ id: "i1", title: "Weekly issue", mailDate: "2026-11-12", status: "Planned", issueType: "issue", publicationCode: "WR", subjectLines: ["Big news"], writer: null }),
    ];
    const today = "2026-11-12";
    // The issue type filter: issues of that category only (no events).
    const withUpdate = [...items, issueFeedItem({ id: "u1", title: "Midday update", mailDate: "2026-11-12", status: "Planned", issueType: "update", publicationCode: "WR", subjectLines: [], writer: null })];
    expect(filterFeed(withUpdate, { today, itemType: "update" }).map((i) => i.id)).toEqual(["u1"]);
    expect(filterFeed(withUpdate, { today, itemType: "issue" }).map((i) => i.id)).toEqual(["i1"]);
    // "Live events": events, livestreams and promo launches (what the week strip shows), never issues or updates.
    const withLive = [
      ...withUpdate,
      issueFeedItem({ id: "l1", title: "Live Q&A", mailDate: "2026-11-12", status: "Planned", issueType: "livestream", publicationCode: "WR", subjectLines: [], writer: null }),
      issueFeedItem({ id: "p1", title: "Launch", mailDate: "2026-11-12", status: "Planned", issueType: "promo_launch", publicationCode: "WR", subjectLines: [], writer: null }),
    ];
    expect(filterFeed(withLive, { today, itemType: "live" }).map((i) => i.id).sort()).toEqual(["e1", "e2", "l1", "p1"]);
    expect(filterFeed(withUpdate, { today, q: "update" }).map((i) => i.id)).toContain("u1");
    expect(filterFeed(items, { today, upcoming: true }).map((i) => i.id)).toEqual(["e1", "i1"]);
    expect(filterFeed(items, { today, upcoming: false }).map((i) => i.id)).toEqual(["i1", "e1", "e2"]);
    expect(filterFeed(items, { today, kind: "issue" }).map((i) => i.id)).toEqual(["i1"]);
    expect(filterFeed(items, { today, channel: "Main room" }).map((i) => i.id)).toEqual(["e1"]);
    expect(filterFeed(items, { today, q: "big news" }).map((i) => i.id)).toEqual(["i1"]);
    expect(filterFeed(items, { today, hideRecurring: true }).map((i) => i.id)).not.toContain("e2");
    expect(filterFeed(items, { today, from: "2026-11-11", to: "2026-11-30" }).map((i) => i.id)).toEqual(["i1"]);
  });

  it("builds whole-week month grids", () => {
    const grid = monthGrid("2026-11");
    expect(grid[0]).toBe("2026-11-01");
    expect(grid.length % 7).toBe(0);
    expect(grid).toContain("2026-11-30");
    expect(monthGrid("2026-02")[0]).toBe("2026-02-01");
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
  });
});

describe("recurrence", () => {
  it("generates cadences and clamps month ends", () => {
    expect(occurrenceDays({ frequency: "weekly", startsOn: "2026-11-03", until: "2026-11-24" }, "2027-01-01")).toEqual([
      "2026-11-03",
      "2026-11-10",
      "2026-11-17",
      "2026-11-24",
    ]);
    expect(occurrenceDays({ frequency: "biweekly", startsOn: "2026-11-03", until: "2026-11-30" }, "2027-01-01")).toEqual(["2026-11-03", "2026-11-17"]);
    expect(occurrenceDays({ frequency: "monthly", startsOn: "2026-01-31", until: "2026-04-30" }, "2027-01-01")).toEqual([
      "2026-01-31",
      "2026-02-28",
      "2026-03-31",
      "2026-04-30",
    ]);
    expect(occurrenceDays({ frequency: "quarterly", startsOn: "2026-01-15", until: null }, "2026-12-31")).toHaveLength(4);
  });

  it("copies the anchor's marketing window to each occurrence", () => {
    const offsets = windowOffsets(ev);
    expect(offsets).toEqual({ preDays: 9, eventDays: 1, postDays: 4 });
    expect(datesForOccurrence("2026-11-17", offsets)).toEqual({ marketingStart: "2026-11-08", eventDate: "2026-11-17", eventEnd: "2026-11-18", marketingEnd: "2026-11-22" });
    const planned = planOccurrences({ frequency: "weekly", startsOn: "2026-11-10", until: "2026-12-01", today: "2026-11-10", existingDays: ["2026-11-10"], offsets, after: "2026-11-10" });
    expect(planned.map((p) => p.eventDate)).toEqual(["2026-11-17", "2026-11-24", "2026-12-01"]);
  });

  it("treats anything but following as a single edit", () => {
    expect(normalizeScope("following")).toBe("following");
    expect(normalizeScope("series")).toBe("following");
    expect(normalizeScope("single")).toBe("single");
    expect(normalizeScope(undefined)).toBe("single");
    expect(normalizeScope("all")).toBe("single");
  });

  it("never copies dates or metrics across a series", () => {
    const shared = sharedFields({ name: "Call", hosts: ["A"], revenue: 900, peakAttendance: 40, eventDate: "2026-11-10", marketingEnd: "2026-11-12", notes: "x" });
    expect(shared).toEqual({ name: "Call", hosts: ["A"], notes: "x" });
  });

  const anchor = { id: "a", seriesId: "s", marketingStart: "2026-11-03", eventDate: "2026-11-10", eventEnd: null, marketingEnd: null };
  const occurrences = [
    { id: "past", seriesId: "s", marketingStart: null, eventDate: "2026-11-03", eventEnd: null, marketingEnd: null },
    anchor,
    { id: "next", seriesId: "s", marketingStart: "2026-11-10", eventDate: "2026-11-17", eventEnd: null, marketingEnd: "2026-11-18" },
    { id: "trashed", seriesId: "s", marketingStart: null, eventDate: "2026-11-24", eventEnd: null, marketingEnd: null, deletedAt: new Date() },
    { id: "other", seriesId: "t", marketingStart: null, eventDate: "2026-11-24", eventEnd: null, marketingEnd: null },
  ];

  it("reaches only later, live occurrences of the same series", () => {
    expect(occurrences.filter((o) => isFollowing(anchor, o)).map((o) => o.id)).toEqual(["next"]);
    expect(isFollowing({ ...anchor, seriesId: null }, occurrences[2]!)).toBe(false);
  });

  it("shifts later occurrences by the anchor's move and copies shared copy only", () => {
    const updates = planFollowingEdit({
      anchorBefore: anchor,
      edited: { name: "Wednesday call", eventDate: "2026-11-11", revenue: 5000, hosts: ["B"] },
      candidates: occurrences,
    });
    expect(updates).toEqual([
      {
        id: "next",
        shared: { name: "Wednesday call", hosts: ["B"] },
        dates: { marketingStart: "2026-11-11", eventDate: "2026-11-18", eventEnd: null, marketingEnd: "2026-11-19" },
      },
    ]);
    const unmoved = planFollowingEdit({ anchorBefore: anchor, edited: { name: "x", eventDate: "2026-11-10" }, candidates: occurrences });
    expect(unmoved[0]!.dates.eventDate).toBe("2026-11-17");
  });

  it("decides what a save does to the series", () => {
    const series = { frequency: "weekly", until: null, active: true };
    // A single-occurrence edit never reshapes the series, whatever the form says.
    expect(seriesAction({ scope: "single", series, repeat: "monthly", until: "2027-01-01" })).toBe("none");
    expect(seriesAction({ scope: "single", series, repeat: null, until: null })).toBe("none");
    expect(seriesAction({ scope: "following", series: null, repeat: "weekly", until: null })).toBe("create");
    expect(seriesAction({ scope: "following", series: null, repeat: null, until: null })).toBe("none");
    expect(seriesAction({ scope: "following", series, repeat: null, until: null })).toBe("stop");
    expect(seriesAction({ scope: "following", series, repeat: "biweekly", until: null })).toBe("reschedule");
    expect(seriesAction({ scope: "following", series, repeat: "weekly", until: "2027-01-01" })).toBe("reschedule");
    expect(seriesAction({ scope: "following", series, repeat: "weekly", until: null })).toBe("propagate");
    expect(cadenceChanged({ ...series, active: false }, "weekly", null)).toBe(true);
  });
});

describe("send stats from Reporting's mailing sends", () => {
  const send = (id: string, pubCode: string, day: string, subject: string, mailed: number, opens: number, clicks: number, revenueCents: number): MailingSendRow => ({
    id,
    pubCode,
    day,
    subject,
    listCode: `${pubCode}L`,
    campaignType: "eLetter Issue",
    mailed,
    opens,
    clicks,
    revenueCents,
  });
  const issues = [
    { id: "wr-a", publicationCode: "WR", mailDate: "2026-11-03", title: "Other topic", subjectLines: ["Unrelated subject"] },
    { id: "wr-b", publicationCode: "WR", mailDate: "2026-11-03", title: "Charts", subjectLines: ["Three charts, one idea"] },
    { id: "mb", publicationCode: "mb", mailDate: "2026-11-04", title: "Coffee", subjectLines: [] },
    { id: "nodate", publicationCode: "WR", mailDate: null, title: "Someday", subjectLines: [] },
  ];

  it("matches by mail date + publication, with the subject line as the tie-breaker", () => {
    const sends = [
      send("s1", "WR", "2026-11-03", "Three charts, one idea", 10000, 4000, 300, 120050),
      send("s2", "WR", "2026-11-03", "{{first_name}}, unrelated SUBJECT!", 500, 100, 5, 0),
      send("s3", "MB", "2026-11-04", "Coffee and markets", 8000, 2400, 160, 0),
      send("s4", "WR", "2026-11-05", "No issue that day", 100, 10, 1, 0),
      send("s5", "ZZ", "2026-11-03", "Not ours", 100, 10, 1, 0),
    ];
    const { matches, unmatched } = matchSendsToIssues(sends, issues);
    expect(Object.fromEntries(matches.map((m) => [m.sendId, m.issueId]))).toEqual({ s1: "wr-b", s2: "wr-a", s3: "mb" });
    expect(matches.find((m) => m.sendId === "s1")!.subjectScore).toBe(2);
    expect(unmatched.sort()).toEqual(["s4", "s5"]);
  });

  it("adds up an issue's sends (one issue mailed to two lists) with weighted rates", () => {
    const sends = [send("a", "WR", "2026-11-03", "Three charts", 10000, 5000, 500, 100000), send("b", "WR", "2026-11-03", "Three charts", 1000, 100, 10, 0)];
    const { matches } = matchSendsToIssues(sends, issues);
    const grouped = sendsByIssue(sends, matches);
    expect(grouped.get("wr-b")?.map((s) => s.id)).toEqual(["a", "b"]);
    const stats = sumSends(grouped.get("wr-b")!);
    expect(stats).toMatchObject({ sends: 2, mailed: 11000, opens: 5100, clicks: 510, revenueCents: 100000 });
    // A plain average of 50% and 10% would be 30%: the weighted rate stays near 46%.
    expect(stats.openRate).toBeCloseTo(5100 / 11000);
    expect(stats.clickToOpen).toBeCloseTo(510 / 5100);
    expect(stats.rpmCents).toBe(Math.round((100000 / 11000) * 1000));
    expect(sumSends([])).toMatchObject({ sends: 0, openRate: null, rpmCents: null });
  });

  it("scores subjects without merge tags, case or punctuation", () => {
    expect(subjectScore("{{fname}}: Three charts, one idea!", ["three charts one idea"])).toBe(2);
    expect(subjectScore("Three charts, one idea (part 2)", ["Three charts, one idea"])).toBe(1);
    expect(subjectScore("Hello", ["Goodbye"])).toBe(0);
    expect(subjectScore("", ["x"])).toBe(0);
  });
});

describe("analytics", () => {
  const rows: SendRow[] = [
    { day: "2026-11-02", pub: "A", sends: 1, mailed: 100000, opens: 50000, clicks: 5000, revenue: 1000 },
    { day: "2026-11-04", pub: "B", sends: 1, mailed: 1000, opens: 100, clicks: 10, revenue: 0 },
    { day: "2026-12-01", pub: "A", sends: 2, mailed: 2000, opens: 600, clicks: 20, revenue: 50 },
  ];

  it("weights rates by send size instead of averaging percentages", () => {
    const [nov] = rollup(rows, "month");
    expect(nov!.bucket).toBe("2026-11");
    expect(nov!.mailed).toBe(101000);
    expect(nov!.openRate).toBeCloseTo(50100 / 101000);
    // A plain average of 50% and 10% would be 30%: the weighted rate stays near 50%.
    expect(nov!.openRate!).toBeGreaterThan(0.49);
    expect(nov!.clickToOpen).toBeCloseTo(5010 / 50100);
    expect(nov!.revenuePerThousand).toBeCloseTo((1000 / 101000) * 1000);
  });

  it("buckets by week, month and quarter and filters publications", () => {
    expect(bucketOf("2026-11-04", "week")).toBe("2026-11-02");
    expect(bucketOf("2026-11-01", "week")).toBe("2026-10-26");
    expect(bucketOf("2026-11-04", "quarter")).toBe("2026-Q4");
    expect(rollup(rows, "quarter")).toHaveLength(1);
    expect(rollup(rows, "month", ["B"])).toHaveLength(1);
    expect(totals(rows, ["A"]).mailed).toBe(102000);
  });

  it("counts summed sends and formats rates with one decimal and money in whole dollars", () => {
    expect(totals(rows).sends).toBe(4);
    expect(formatStat(0.2484, "pct")).toBe("24.8%");
    expect(formatStat(0.0123, "pct")).toBe("1.2%");
    expect(formatStat(1234.56, "usd")).toBe("$1,235");
    expect(formatStat(9.9, "usd")).toBe("$10");
    expect(formatStat(0.00375, "pct", 2)).toBe("0.38%");
  });

  it("makes axis ticks that never go negative", () => {
    expect(niceTicks([0.02, 0.05], true)[0]).toBe(0);
    const zoomed = niceTicks([0.41, 0.45], false);
    expect(zoomed[0]).toBeGreaterThan(0);
    expect(zoomed.every((t) => t >= 0)).toBe(true);
    expect(niceTicks([], false)).toEqual([0, 1]);
  });

  it("has one period for the whole page: a preset, a typed range, or the last 12 months", () => {
    const today = "2026-12-04";
    expect(analyticsPeriod({}, today)).toEqual({ from: "2025-12-05", to: today, days: 365 });
    expect(analyticsPeriod({ days: "30" }, today)).toEqual({ from: "2026-11-05", to: today, days: 30 });
    expect(analyticsPeriod({ days: "30", to: "2026-11-30" }, today)).toEqual({ from: "2026-11-01", to: "2026-11-30", days: 30 });
    // The old Send stats "Last 7 days" and typed ranges become a custom period.
    expect(analyticsPeriod({ days: "7" }, today)).toEqual({ from: "2026-11-28", to: today, days: null });
    expect(analyticsPeriod({ from: "2026-10-01", to: "2026-10-31" }, today)).toEqual({ from: "2026-10-01", to: "2026-10-31", days: null });
    // A future `to`, a backwards or too-long range, or junk falls back.
    expect(analyticsPeriod({ to: "2027-01-01" }, today).to).toBe(today);
    expect(analyticsPeriod({ from: "2026-11-01", to: "2026-10-01" }, today).days).toBe(365);
    expect(analyticsPeriod({ from: "2020-01-01" }, today).days).toBe(365);
    expect(analyticsPeriod({ days: "abc", from: "nope" }, today).days).toBe(365);
  });

  it("starts charts at a whole week, month or quarter, so the first point is not a partial dip", () => {
    // 2026-02-18 is a Wednesday.
    expect(bucketStart("2026-02-18", "week")).toBe("2026-02-16");
    expect(bucketStart("2026-02-18", "month")).toBe("2026-02-01");
    expect(bucketStart("2026-02-18", "quarter")).toBe("2026-01-01");
    expect(bucketStart("2026-12-04", "quarter")).toBe("2026-10-01");
    // Rows load from the earliest start; a week can start before its quarter.
    expect(chartDataFrom("2026-02-18")).toBe("2026-01-01");
    expect(chartDataFrom("2026-01-01")).toBe("2025-12-29");
    const rows: SendRow[] = ["2025-12-30", "2026-01-05", "2026-02-10", "2026-02-20"].map((day) => ({ day, pub: "A", sends: 1, mailed: 100, opens: 10, clicks: 1, revenue: 1 }));
    expect(chartRows(rows, "2026-02-18", "month").map((r) => r.day)).toEqual(["2026-02-10", "2026-02-20"]);
    expect(chartRows(rows, "2026-02-18", "quarter").map((r) => r.day)).toEqual(["2026-01-05", "2026-02-10", "2026-02-20"]);
    expect(rollup(chartRows(rows, "2026-02-18", "month"), "month")[0]).toMatchObject({ bucket: "2026-02", sends: 2 });
  });

  it("links pages of the Sends table with the same period", () => {
    const preset = analyticsPeriod({ days: "90" }, "2026-12-04");
    expect(analyticsHref(preset, undefined)).toBe("/editorial/analytics?days=90");
    expect(analyticsHref(preset, undefined, 2)).toBe("/editorial/analytics?days=90&page=2");
    const typedTo = analyticsPeriod({ days: "90", to: "2026-11-30" }, "2026-12-04");
    expect(analyticsHref(typedTo, "2026-11-30")).toBe("/editorial/analytics?days=90&to=2026-11-30");
    const custom = analyticsPeriod({ from: "2026-10-01", to: "2026-10-31" }, "2026-12-04");
    expect(analyticsHref(custom, "2026-10-31", 3)).toBe("/editorial/analytics?from=2026-10-01&to=2026-10-31&page=3");
  });

  it("sends the old Send stats links to Analytics with their period", () => {
    expect(statsRedirect({})).toBe("/editorial/analytics");
    expect(statsRedirect({ from: "2026-10-01", to: "2026-10-31", page: "2" })).toBe("/editorial/analytics?from=2026-10-01&to=2026-10-31");
    expect(statsRedirect({ days: "7" })).toBe("/editorial/analytics?days=7");
    expect(statsRedirect({ days: "x", from: "bad", to: ["2026-10-31", "2026-11-01"] })).toBe("/editorial/analytics?to=2026-10-31");
  });
});

describe("what's working", () => {
  const send = (issueId: string, pub: string, day: string, mailed: number, clicks: number, revenue: number): WorkingSend => ({
    issueId,
    title: `Issue ${issueId}`,
    pub,
    day,
    issueType: null,
    writer: null,
    subject: null,
    mailed,
    opens: mailed / 2,
    clicks,
    revenue,
  });
  const sends = [
    send("a1", "A", "2026-11-10", 10000, 500, 2000),
    send("a2", "A", "2026-11-11", 10000, 100, 200),
    send("a3", "A", "2026-11-12", 100, 50, 0),
    send("b1", "B", "2026-11-12", 1000, 30, 0),
    send("old", "A", "2026-09-01", 10000, 9000, 90000),
  ];

  it("ranks sends against their own publication from the data", () => {
    const facts = whatsWorkingFacts(sends, "2026-11-17", 30);
    expect(facts.sends).toBe(4);
    expect(facts.top[0]!.issueId).toBe("a1");
    expect(facts.top.map((t) => t.issueId)).not.toContain("old");
    // a3 is too small next to A's other sends to rank.
    expect(facts.top.map((t) => t.issueId)).not.toContain("a3");
    expect(facts.laggards.map((l) => l.issueId)).toContain("a2");
    const a = facts.publications.find((p) => p.code === "A")!;
    expect(a.clickRate).toBeCloseTo(650 / 20100);
  });

  it("puts brand context and facts in the prompt, and drops invented rows", () => {
    const facts = whatsWorkingFacts(sends, "2026-11-17", 30);
    const prompt = whatsWorkingPrompt(facts, "Brand: Test (General)");
    expect(prompt).toContain("Brand: Test (General)");
    expect(prompt).toContain('"issueId":"a1"');
    const clean = normalizeWhatsWorking(
      {
        summary: " ok ",
        patterns: ["p"],
        topPerformers: [
          { issueId: "a1", why: "good" },
          { issueId: "made-up", why: "x" },
        ],
        publications: [
          { code: "A", whatsWorking: "w", recommendation: "r" },
          { code: "Z", whatsWorking: "w", recommendation: "r" },
        ],
        tryNext: [],
      },
      facts,
    );
    expect(clean.summary).toBe("ok");
    expect(clean.topPerformers.map((t) => t.issueId)).toEqual(["a1"]);
    expect(clean.publications.map((p) => p.code)).toEqual(["A"]);
  });
});

describe("CUB Collector", () => {
  it("parses scores and averages them", () => {
    expect(parseScore("10")).toBe(10);
    expect(parseScore("0")).toBe(0);
    expect(parseScore("11")).toBeNull();
    expect(parseScore("7.5")).toBeNull();
    expect(parseScore("")).toBeNull();
    const avg = averageScores([
      { scoreHeadline: 8, scoreStory: 6, scoreOffer: 7, scoreOverall: 7 },
      { scoreHeadline: 9, scoreStory: 7, scoreOffer: 5, scoreOverall: 6 },
      { scoreHeadline: 6, scoreStory: 8, scoreOffer: 6, scoreOverall: 8 },
    ]);
    expect(avg).toMatchObject({ count: 3, scoreHeadline: 7.7, scoreStory: 7, scoreOffer: 6, scoreOverall: 7, overall: 6.9 });
    expect(averageScores([]).overall).toBeNull();
  });

  it("sets the default deadline two business days out at 3:30pm Eastern", () => {
    // Thursday Nov 19 2026, 10:00 ET → Monday Nov 23, 3:30pm EST (20:30 UTC).
    expect(defaultDeadline(new Date("2026-11-19T15:00:00Z")).toISOString()).toBe("2026-11-23T20:30:00.000Z");
    // Summer time: Monday Jul 6 → Wednesday Jul 8, 3:30pm EDT (19:30 UTC).
    expect(defaultDeadline(new Date("2026-07-06T14:00:00Z")).toISOString()).toBe("2026-07-08T19:30:00.000Z");
    expect(toZonedInput(zonedToUtc("2026-03-09", "09:05", "America/New_York"), "America/New_York")).toBe("2026-03-09T09:05");
  });

  it("names zip entries by reviewer without collisions", () => {
    expect(zipEntryNames([
      { reviewerName: "Ann Lee", filename: "draft.docx" },
      { reviewerName: "Ann Lee", filename: "draft.docx" },
      { reviewerName: "B/C", filename: "x.pdf" },
    ])).toEqual(["Ann Lee - draft.docx", "Ann Lee - draft (2).docx", "B C - x.pdf"]);
  });
});
