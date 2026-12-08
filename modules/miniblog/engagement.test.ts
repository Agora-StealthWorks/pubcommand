import { describe, expect, it } from "vitest";
import { MAX_ACTIVE_MS, adZoneLabel, adZoneUrl, cleanReferrerHost, formatDuration, isAdZoneUrl, parseBeacon, parseZoneKey, trafficTables } from "./engagement";
import { postStats } from "./stats";
import { isTrackableUrl } from "./links";

const POST = "11111111-2222-4333-8444-555555555555";

describe("Mini-Blog engagement beacon", () => {
  it("keeps time on page and scroll, capped", () => {
    expect(parseBeacon({ p: POST, ms: 12_345.6, s: 87.2 })).toEqual({ postId: POST, activeMs: 12_346, scrollPct: 87, zone: null });
    expect(parseBeacon({ p: POST, ms: 10 * MAX_ACTIVE_MS, s: 400 })).toMatchObject({ activeMs: MAX_ACTIVE_MS, scrollPct: 100 });
  });

  it("refuses beacons that name no post or carry nothing", () => {
    expect(parseBeacon(null)).toBeNull();
    expect(parseBeacon({ p: "not-a-post", ms: 100 })).toBeNull();
    expect(parseBeacon({ p: POST })).toBeNull();
    expect(parseBeacon({ p: POST, ms: -5, s: "x" })).toBeNull();
    expect(parseBeacon([POST])).toBeNull();
  });

  it("reads ad-zone clicks and nothing else as a zone", () => {
    expect(parseBeacon({ p: POST, z: "top:kevel-1" })?.zone).toEqual({ slot: "top", zoneId: "kevel-1" });
    expect(parseZoneKey("content:taboola")).toEqual({ slot: "content", zoneId: "taboola" });
    expect(parseZoneKey("side:taboola")).toBeNull();
    expect(parseZoneKey("top:Bad Id")).toBeNull();
    expect(parseZoneKey("top:a:b")).toBeNull();
  });
});

describe("Mini-Blog ad-zone links", () => {
  it("are stored as adzone: urls that the click redirect never follows", () => {
    const url = adZoneUrl("top", "kevel-1");
    expect(url).toBe("adzone:top:kevel-1");
    expect(isAdZoneUrl(url)).toBe(true);
    expect(isTrackableUrl(url)).toBe(false);
    expect(adZoneLabel("content", "Taboola feed")).toBe("Content ad zone · Taboola feed");
  });
});

describe("Mini-Blog referrers and durations", () => {
  it("keeps a clean host, never the Mini-Blog's own", () => {
    expect(cleanReferrerHost("www.Google.com")).toBe("google.com");
    expect(cleanReferrerHost("t.co:443")).toBe("t.co");
    expect(cleanReferrerHost("acme.pubcommand.com", "acme.pubcommand.com")).toBeNull();
    expect(cleanReferrerHost("javascript:alert(1)")).toBeNull();
    expect(cleanReferrerHost("intranet")).toBeNull();
    expect(cleanReferrerHost("")).toBeNull();
  });

  it("formats time on page", () => {
    expect(formatDuration(null)).toBe("—");
    expect(formatDuration(0)).toBe("0s");
    expect(formatDuration(42_400)).toBe("42s");
    expect(formatDuration(72_400)).toBe("1m 12s");
  });
});

describe("Mini-Blog post stats", () => {
  it("averages time on page over measured views and reports read to the end", () => {
    const stats = postStats([POST], [{ postId: POST, views: 10, unique: 8, timed: 4, activeMsTotal: 200_000, scrolled: 5, readToEnd: 2 }], [], [], []).get(POST)!;
    expect(stats.avgActiveMs).toBe(50_000);
    expect(stats.timedViews).toBe(4);
    expect(stats.readToEnd).toBeCloseTo(0.4);
  });

  it("has no average before anything was measured", () => {
    const stats = postStats([POST], [{ postId: POST, views: 3, unique: 3 }], [], [], []).get(POST)!;
    expect(stats.avgActiveMs).toBeNull();
    expect(stats.readToEnd).toBeNull();
  });
});

describe("Mini-Blog traffic tables", () => {
  it("lists values per dimension, biggest first, with (none) last and CTR from unique counts", () => {
    const tables = trafficTables(
      ["utm_source", "utm_campaign", "referrer"],
      [
        { dimension: "utm_source", value: "fb", views: 5, unique: 4 },
        { dimension: "utm_source", value: "email", views: 9, unique: 6 },
        { dimension: "utm_source", value: null, views: 20, unique: 15 },
        { dimension: "referrer", value: "google.com", views: 3, unique: 3 },
      ],
      [{ dimension: "utm_source", value: "email", clicks: 4, unique: 3 }],
    );
    expect(tables.map((table) => table.dimension)).toEqual(["utm_source", "referrer"]);
    expect(tables[0]!.rows.map((row) => row.value)).toEqual(["email", "fb", "(none)"]);
    expect(tables[0]!.rows[0]).toMatchObject({ views: 9, uniqueViews: 6, clicks: 4, uniqueClickers: 3, ctr: 0.5 });
    expect(tables[0]!.rows[1]!.ctr).toBe(0);
  });

  it("leaves out a dimension with only (none)", () => {
    expect(trafficTables(["device"], [{ dimension: "device", value: null, views: 4, unique: 4 }], [])).toEqual([]);
  });
});
