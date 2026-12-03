import { describe, expect, it, vi } from "vitest";
import { cached, clearLiveCache } from "./cache";
import { easternHour, hoursFromIntervals, keenBoard, keenFields, KEEN_FIELD_DEFAULTS, promoRows, rankGroups } from "./keen";
import { linkNameFromUrl, parseBoard, parseTotals } from "./parse";
import { canOpenBoard, groupTotal } from "./sources";
import { short, hourLabel } from "./style";

/** Joe's Live Boards: reading the feeds, the minute cache, and the per-board lock. No network. */

// Shaped like joessandlot.com/oxford/api/data.
const BOARD = {
  revenue: 74204.5,
  orders: 202,
  aov: 367.3,
  hours: [4600, 1500, 7500, ...Array(21).fill(0)],
  publications: [{ name: "Skousen Wealth Network", orders: 4, revenue: 17342 }],
  offers: [{ name: "WIA TICKER", orders: 6, revenue: 11090 }],
  promos: [
    { campaign: "SWN LAUNCH", code: "ESWN26C000000002", url: "https://example.com/p/LAUNCH29951YRSWNLT2YROXC", source: "The Oxford Club", method: "House email", orders: 2, revenue: 5990, aov: 2995, standard: 2, upsells: 0, crosssells: 0 },
    { campaign: "WIA TICKER", code: "EWIA6C00", url: "", source: "", method: "", orders: "4", revenue: "$7,100" },
  ],
  checked_at: "2026-12-02T19:28:00Z",
};

describe("parse (Joe's Sandlot format)", () => {
  it("reads a board", () => {
    const b = parseBoard(BOARD);
    expect(b.revenue).toBe(74204.5);
    expect(b.orders).toBe(202);
    expect(b.hours).toHaveLength(24);
    expect(b.hours.slice(0, 3)).toEqual([4600, 1500, 7500]);
    expect(b.publications[0]).toEqual({ name: "Skousen Wealth Network", orders: 4, revenue: 17342 });
    expect(b.promos[0]).toMatchObject({ code: "ESWN26C000000002", linkName: "LAUNCH29951YRSWNLT2YROXC", method: "House email" });
    expect(b.promos[1]).toMatchObject({ orders: 4, revenue: 7100, url: "", linkName: "" });
    expect(b.checkedAt).toBe("2026-12-02T19:28:00Z");
  });

  it("never throws on junk", () => {
    const b = parseBoard({ revenue: "x", hours: "nope", promos: [null, 3, { url: "javascript:alert(1)" }] });
    expect(b.revenue).toBe(0);
    expect(b.hours).toEqual(Array(24).fill(0));
    expect(b.promos[2]!.url).toBe("");
    expect(parseBoard(null).orders).toBe(0);
  });

  it("reads a totals feed", () => {
    const t = parseTotals({ groups: [{ key: "banyan", name: "Banyan Hill", ok: true, orders: 96, revenue: 48172 }, { key: "validea", ok: false, note: "not live" }], by_hour: [1, 2] });
    expect(t.groups.map((g) => [g.key, g.ok, g.revenue])).toEqual([
      ["banyan", true, 48172],
      ["validea", false, 0],
    ]);
    expect(t.hours.slice(0, 3)).toEqual([1, 2, 0]);
  });

  it("names a promo link from its URL", () => {
    expect(linkNameFromUrl("https://x.com/a/b/DIVIDETO59OXFLTOMT1OMT2?x=1")).toBe("DIVIDETO59OXFLTOMT1OMT2");
    expect(linkNameFromUrl("not a url")).toBe("");
  });
});

describe("Keen", () => {
  it("buckets hourly intervals by Eastern hour, across daylight saving", () => {
    expect(easternHour("2026-12-02T14:00:00.000-05:00")).toBe(14);
    expect(easternHour("2026-07-02T14:00:00.000-04:00")).toBe(14);
    expect(easternHour("2026-12-02T05:00:00.000Z")).toBe(0);
    const hours = hoursFromIntervals([
      { timeframe: { start: "2026-12-02T00:00:00.000-05:00" }, value: 10 },
      { timeframe: { start: "2026-12-02T13:00:00.000-05:00" }, value: 25.5 },
    ]);
    expect(hours[0]).toBe(10);
    expect(hours[13]).toBe(25.5);
  });

  it("joins revenue and order counts per group, biggest first", () => {
    const rows = rankGroups(
      [
        { publication: "A", result: 100 },
        { publication: "B", result: 300 },
      ],
      [
        { publication: "A", result: 4 },
        { publication: "B", result: 1 },
        { publication: "C", result: 2 },
      ],
      "publication",
    );
    expect(rows).toEqual([
      { name: "B", revenue: 300, orders: 1 },
      { name: "A", revenue: 100, orders: 4 },
      { name: "C", revenue: 0, orders: 2 },
    ]);
  });

  it("builds promo rows on the configured property names", () => {
    const f = keenFields({ code: "promo", url: "link" });
    expect(f.collection).toBe(KEEN_FIELD_DEFAULTS.collection);
    const rows = promoRows([{ promo: "X1", campaign: "C", link: "https://e.com/LINK1", source: "S", method: "Email", result: 50 }], [{ promo: "X1", campaign: "C", link: "https://e.com/LINK1", source: "S", method: "Email", result: 2 }], f);
    expect(rows).toEqual([{ campaign: "C", code: "X1", linkName: "LINK1", url: "https://e.com/LINK1", source: "S", method: "Email", orders: 2, revenue: 50 }]);
  });

  it("asks Keen for today in Eastern time with the read key in the header", async () => {
    const urls: string[] = [];
    const fake = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      urls.push(String(url));
      expect((init?.headers as Record<string, string>).Authorization).toBe("READKEY");
      const u = new URL(String(url));
      const result = u.searchParams.get("interval") ? [] : u.searchParams.get("group_by") ? [] : u.pathname.endsWith("/count") ? 3 : 120;
      return new Response(JSON.stringify({ result }), { headers: { "content-type": "application/json" } });
    }) as unknown as typeof fetch;
    const board = await keenBoard("proj123", "READKEY", null, fake);
    expect(board).toMatchObject({ revenue: 120, orders: 3 });
    expect(urls).toHaveLength(9);
    expect(new URL(urls[0]!).searchParams.get("timezone")).toBe("America/New_York");
    expect(new URL(urls[0]!).searchParams.get("timeframe")).toBe("this_1_days");
  });
});

describe("minute cache", () => {
  it("shares one read inside the TTL and reloads after it", async () => {
    clearLiveCache("t:");
    let t = 0;
    const now = () => t;
    const load = vi.fn(async () => t);
    expect(await cached("t:a", load, 1000, now)).toBe(0);
    t = 500;
    expect(await cached("t:a", load, 1000, now)).toBe(0);
    t = 1500;
    expect(await cached("t:a", load, 1000, now)).toBe(1500);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("remembers a failure briefly, then tries again", async () => {
    clearLiveCache("t:");
    let t = 0;
    const now = () => t;
    const load = vi.fn().mockRejectedValueOnce(new Error("down")).mockResolvedValueOnce("ok");
    await expect(cached("t:b", load, 55_000, now)).rejects.toThrow("down");
    t = 10_000;
    await expect(cached("t:b", load, 55_000, now)).rejects.toThrow("down");
    expect(load).toHaveBeenCalledTimes(1);
    t = 31_000;
    expect(await cached("t:b", load, 55_000, now)).toBe("ok");
  });
});

describe("a locked card", () => {
  it("shows top-line numbers but no board link to people outside its organization", async () => {
    clearLiveCache();
    const fake = vi.fn(async () => new Response(JSON.stringify(BOARD), { headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fake);
    try {
      const row = {
        id: `lock-test-${Date.now()}`, name: "Oxford Group", publisher: null, kind: "sandlot_board", feedLabel: "Order stream", endpoint: "https://feed.example.com/board", secretEnc: null, settings: null,
        enabled: true, locked: true, linkedOrganizationId: "org-1", status: "OK", lastError: null,
      } as unknown as Parameters<typeof groupTotal>[0];
      const outside = await groupTotal(row, { allBoards: false, organizationIds: ["org-2"] });
      expect(outside).toMatchObject({ revenue: 74204.5, orders: 202, hasBoard: false, locked: true });
      const member = await groupTotal(row, { allBoards: false, organizationIds: ["org-1"] });
      expect(member).toMatchObject({ hasBoard: true, locked: false });
      expect(fake).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("board lock", () => {
  const org = "11111111-1111-1111-1111-111111111111";
  it("is open to everyone by default", () => {
    expect(canOpenBoard({ locked: false, linkedOrganizationId: org }, { allBoards: false, organizationIds: [] })).toBe(true);
  });
  it("opens a locked board only for its organization's members and the console", () => {
    const row = { locked: true, linkedOrganizationId: org };
    expect(canOpenBoard(row, { allBoards: false, organizationIds: ["other"] })).toBe(false);
    expect(canOpenBoard(row, { allBoards: false, organizationIds: [org] })).toBe(true);
    expect(canOpenBoard(row, { allBoards: true })).toBe(true);
    expect(canOpenBoard({ locked: true, linkedOrganizationId: null }, { allBoards: false, organizationIds: [org] })).toBe(false);
  });
});

describe("labels", () => {
  it("formats like Joe's board", () => {
    expect(short(4600)).toBe("$4.6k");
    expect(short(581)).toBe("$581");
    expect(short(15000)).toBe("$15k");
    expect(hourLabel(0)).toBe("12a");
    expect(hourLabel(13)).toBe("1p");
  });
});
