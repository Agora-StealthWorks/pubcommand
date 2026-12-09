import { describe, expect, it } from "vitest";
import {
  addDays,
  beforeTracking,
  bucketLabel,
  canResetRoomStats,
  fillTimeline,
  LIVE_WINDOW_MS,
  MAX_FILLED_BUCKETS,
  num,
  reportQuery,
  resetNote,
  showNum,
  statsHref,
  statsRange,
} from "./stats";

const NY = "America/New_York";
// 2026-12-09 15:30 in New York (EST, UTC-5).
const NOW = Date.parse("2026-12-09T20:30:00Z");

describe("statsRange presets (organization time zone)", () => {
  it("defaults to All time: no from, no to", () => {
    const r = statsRange({}, NY, NOW);
    expect(r).toMatchObject({ preset: "all", from: null, to: null, bucket: "auto", error: null });
    expect(reportQuery(r)).toEqual({});
  });

  it("Live now looks back three hours", () => {
    const r = statsRange({ range: "live" }, NY, NOW);
    expect(r.from!.getTime()).toBe(NOW - LIVE_WINDOW_MS);
    expect(r.to).toBeNull();
  });

  it("Today starts at local midnight; Yesterday is the whole local day before", () => {
    expect(statsRange({ range: "today" }, NY, NOW).from!.toISOString()).toBe("2026-12-09T05:00:00.000Z");
    const y = statsRange({ range: "yesterday" }, NY, NOW);
    expect(y.from!.toISOString()).toBe("2026-12-08T05:00:00.000Z");
    expect(y.to!.toISOString()).toBe("2026-12-09T05:00:00.000Z");
  });

  it("Last 7 and 30 days include today", () => {
    expect(statsRange({ range: "7d" }, NY, NOW).from!.toISOString()).toBe("2026-12-03T05:00:00.000Z");
    expect(statsRange({ range: "30d" }, NY, NOW).from!.toISOString()).toBe("2026-11-10T05:00:00.000Z");
  });

  it("a day just after local midnight is still that local day (not UTC's)", () => {
    // 2026-12-10 03:00 UTC is still Dec 9 in New York.
    expect(statsRange({ range: "today" }, NY, Date.parse("2026-12-10T03:00:00Z")).from!.toISOString()).toBe("2026-12-09T05:00:00.000Z");
  });

  it("days follow daylight saving", () => {
    // Summer: UTC-4.
    expect(statsRange({ range: "today" }, NY, Date.parse("2026-07-01T12:00:00Z")).from!.toISOString()).toBe("2026-07-01T04:00:00.000Z");
  });

  it("an unknown range or bucket falls back", () => {
    expect(statsRange({ range: "forever", bucket: "week" }, NY, NOW)).toMatchObject({ preset: "all", bucket: "auto" });
  });

  it("keeps a chosen bucket and sends it", () => {
    const r = statsRange({ range: "today", bucket: "five" }, NY, NOW);
    expect(reportQuery(r)).toEqual({ from: "2026-12-09T05:00:00.000Z", bucket: "five" });
  });
});

describe("statsRange custom dates", () => {
  it("reads date and time in the organization's time zone", () => {
    const r = statsRange({ range: "custom", fromDate: "2026-12-01", fromTime: "09:30", toDate: "2026-12-02", toTime: "18:00" }, NY, NOW);
    expect(r.error).toBeNull();
    expect(r.from!.toISOString()).toBe("2026-12-01T14:30:00.000Z");
    expect(r.to!.toISOString()).toBe("2026-12-02T23:00:00.000Z");
  });

  it("missing times mean the whole day", () => {
    const r = statsRange({ range: "custom", fromDate: "2026-12-01", toDate: "2026-12-01" }, NY, NOW);
    expect(r.from!.toISOString()).toBe("2026-12-01T05:00:00.000Z");
    expect(r.to!.toISOString()).toBe("2026-12-02T04:59:00.000Z");
  });

  it("an open end is allowed", () => {
    const r = statsRange({ range: "custom", fromDate: "2026-12-01" }, NY, NOW);
    expect(r.to).toBeNull();
    expect(reportQuery(r)).toEqual({ from: "2026-12-01T05:00:00.000Z" });
  });

  it("refuses bad input with a message", () => {
    expect(statsRange({ range: "custom" }, NY, NOW).error).toMatch(/Pick a start date/);
    expect(statsRange({ range: "custom", fromDate: "12/01/2026" }, NY, NOW).error).toMatch(/not a date/);
    expect(statsRange({ range: "custom", fromDate: "2026-12-01", fromTime: "9am" }, NY, NOW).error).toMatch(/09:30/);
    expect(statsRange({ range: "custom", fromDate: "2026-02-30" }, NY, NOW).error).toMatch(/not a real/);
    expect(statsRange({ range: "custom", fromDate: "2026-12-05", toDate: "2026-12-01" }, NY, NOW).error).toMatch(/after the end/);
    expect(statsRange({ range: "custom", fromDate: "2027-01-01" }, NY, NOW).error).toMatch(/future/);
  });

  it("a refused range reports everything and keeps what was typed", () => {
    const r = statsRange({ range: "custom", fromDate: "2026-12-05", toDate: "2026-12-01" }, NY, NOW);
    expect(r).toMatchObject({ from: null, to: null, fromDate: "2026-12-05", toDate: "2026-12-01" });
  });
});

describe("links and helpers", () => {
  it("statsHref keeps custom dates only for Custom, and a non-auto bucket", () => {
    expect(statsHref("/rooms/r1/stats", { range: "today", bucket: "hour", fromDate: "2026-12-01" })).toBe("/rooms/r1/stats?range=today&bucket=hour");
    expect(statsHref("/rooms/r1/stats", { range: "custom", fromDate: "2026-12-01", fromTime: "09:00", bucket: "auto" })).toBe("/rooms/r1/stats?range=custom&fromDate=2026-12-01&fromTime=09%3A00");
  });

  it("addDays crosses months and years", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("num and showNum degrade to a dash for older builds", () => {
    expect(num(undefined)).toBeNull();
    expect(num("4")).toBeNull();
    expect(num(Number.NaN)).toBeNull();
    expect(num(3)).toBe(3);
    expect(showNum(null)).toBe("—");
    expect(showNum(1234.5, " h")).toBe("1,234.5 h");
  });

  it("resetNote names the reset time in the zone", () => {
    expect(resetNote(null, NY)).toBeNull();
    expect(resetNote("2026-12-09T20:30:00Z", NY)).toBe("Stats since December 9, 2026 at 3:30 PM EST");
  });

  it("beforeTracking: from before tracking (or from the start) shows the note", () => {
    expect(beforeTracking({ from: null, trackedSince: "2026-12-09T00:00:00Z" })).toBe(true);
    expect(beforeTracking({ from: "2026-12-01T00:00:00Z", trackedSince: "2026-12-09T00:00:00Z" })).toBe(true);
    expect(beforeTracking({ from: "2026-12-09T01:00:00Z", trackedSince: "2026-12-09T00:00:00Z" })).toBe(false);
    expect(beforeTracking({ from: null, trackedSince: null })).toBe(false);
  });
});

describe("fillTimeline", () => {
  const p = (at: string, watchers = 0, joins = 0, clicks = 0) => ({ at, watchers, joins, clicks });

  it("fills the empty buckets between from and to", () => {
    const out = fillTimeline([p("2026-12-09T20:02:00.000Z", 5, 1, 0)], { from: "2026-12-09T20:00:30.000Z", to: "2026-12-09T20:03:10.000Z", bucket: "minute" });
    expect(out.map((x) => x.at.slice(11, 16))).toEqual(["20:00", "20:01", "20:02", "20:03"]);
    expect(out[2]).toMatchObject({ watchers: 5, joins: 1 });
    expect(out[0]).toMatchObject({ watchers: 0, joins: 0, clicks: 0 });
  });

  it("starts at the first point for All time", () => {
    const out = fillTimeline([p("2026-12-07T00:00:00.000Z", 1), p("2026-12-09T00:00:00.000Z", 2)], { from: null, to: "2026-12-09T20:00:00.000Z", bucket: "day" });
    expect(out.map((x) => x.at.slice(0, 10))).toEqual(["2026-12-07", "2026-12-08", "2026-12-09"]);
  });

  it("leaves very long ranges as sent", () => {
    const pts = [p("2026-01-01T00:00:00.000Z", 1)];
    expect(fillTimeline(pts, { from: "2026-01-01T00:00:00.000Z", to: new Date(Date.parse("2026-01-01T00:00:00Z") + MAX_FILLED_BUCKETS * 60_000).toISOString(), bucket: "minute" })).toEqual(pts);
    expect(fillTimeline([], { from: null, to: "2026-12-09T20:00:00.000Z", bucket: "hour" })).toEqual([]);
  });

  it("labels buckets", () => {
    expect(bucketLabel("2026-12-09T20:05:00.000Z", "five", NY)).toBe("3:05 PM");
    expect(bucketLabel("2026-12-09T20:00:00.000Z", "hour", NY, true)).toBe("Dec 9 3:00 PM");
    expect(bucketLabel("2026-12-09T00:00:00.000Z", "day", NY)).toBe("Dec 9");
  });
});

describe("canResetRoomStats: platform admins only", () => {
  const base = { staffReady: true, impersonating: false, agent: false };
  it("super admins and admins may", () => {
    expect(canResetRoomStats({ ...base, staffRole: "SUPER_ADMIN" })).toBe(true);
    expect(canResetRoomStats({ ...base, staffRole: "ADMIN" })).toBe(true);
  });
  it("other staff, organization admins (no staff role), impersonation, agents and unready sessions may not", () => {
    expect(canResetRoomStats({ ...base, staffRole: "SUPPORT" })).toBe(false);
    expect(canResetRoomStats({ ...base, staffRole: "OPS" })).toBe(false);
    expect(canResetRoomStats({ ...base, staffRole: null })).toBe(false);
    expect(canResetRoomStats({ ...base, staffRole: "ADMIN", impersonating: true })).toBe(false);
    expect(canResetRoomStats({ ...base, staffRole: "ADMIN", agent: true })).toBe(false);
    expect(canResetRoomStats({ ...base, staffRole: "ADMIN", staffReady: false })).toBe(false);
  });
});
