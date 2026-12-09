import { describe, expect, it, vi } from "vitest";
import { calendarStartIso, pushEventStart, resyncAllRooms, roomFollowsEvent, type EventStart } from "./calendar-sync";
import { roomsClient } from "./client";

const config = { baseUrl: "http://rooms.test", publicUrl: "http://rooms.test", token: "t".repeat(32) };
const ORG = "00000000-0000-4000-8000-000000000001";
const BRAND = "00000000-0000-4000-8000-0000000000b1";
const OTHER_BRAND = "00000000-0000-4000-8000-0000000000b2";
const EVENT = "00000000-0000-4000-8000-0000000000e1";

const day = (d: string) => new Date(`${d}T00:00:00.000Z`);

/** A fake Webinar Rooms admin API: GET /rooms (filtered by calendarEventRef) and PATCH /rooms/<id>. */
function fakeRooms(rooms: Record<string, unknown>[]) {
  const patches: { id: string; body: unknown }[] = [];
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    const u = new URL(url);
    if (init.method === "GET" && u.pathname === "/live/api/admin/rooms") {
      const ref = u.searchParams.get("calendarEventRef");
      return Response.json({ rooms: ref ? rooms.filter((r) => r.calendarEventRef === ref) : rooms });
    }
    const m = /^\/live\/api\/admin\/rooms\/([^/]+)$/.exec(u.pathname);
    if (init.method === "PATCH" && m) {
      const body = JSON.parse(String(init.body));
      patches.push({ id: m[1]!, body });
      return Response.json({ room: { id: m[1], ...body } });
    }
    return Response.json({ error: "not_found" }, { status: 404 });
  });
  return { api: roomsClient("pubcommand:test", config, fetch), patches, fetch };
}

const room = (id: string, extra: Record<string, unknown> = {}) => ({ id, brandRef: BRAND, countdownSource: "CALENDAR", calendarEventRef: EVENT, startsAt: null, title: id, ...extra });
const event = (extra: Partial<EventStart> = {}): EventStart => ({ id: EVENT, organizationId: ORG, brandId: BRAND, eventDate: day("2026-12-15"), startTime: "20:00", ...extra });

describe("calendarStartIso", () => {
  it("reads the date and start time in the organization's zone", () => {
    expect(calendarStartIso(day("2026-12-15"), "20:00", "America/New_York")).toBe("2026-12-16T01:00:00.000Z");
    expect(calendarStartIso(day("2026-12-15"), "20:00", "America/Los_Angeles")).toBe("2026-12-16T04:00:00.000Z");
    expect(calendarStartIso(day("2026-12-15"), "09:30", "Europe/London")).toBe("2026-12-15T09:30:00.000Z");
  });

  it("follows daylight saving time", () => {
    expect(calendarStartIso(day("2026-07-01"), "20:00", "America/New_York")).toBe("2026-07-02T00:00:00.000Z");
    // The day clocks go back in New York (2026-11-01): after 2 AM it is EST again.
    expect(calendarStartIso(day("2026-11-01"), "12:00", "America/New_York")).toBe("2026-11-01T17:00:00.000Z");
  });

  it("is null without a date or a time, or with a garbled time", () => {
    expect(calendarStartIso(null, "20:00", "America/New_York")).toBeNull();
    expect(calendarStartIso(day("2026-12-15"), null, "America/New_York")).toBeNull();
    expect(calendarStartIso(day("2026-12-15"), "8pm", "America/New_York")).toBeNull();
  });

  it("falls back to New York for an unknown zone", () => {
    expect(calendarStartIso(day("2026-12-15"), "20:00", "Not/AZone")).toBe("2026-12-16T01:00:00.000Z");
  });
});

describe("pushEventStart", () => {
  const deps = (api: ReturnType<typeof fakeRooms>["api"], events: EventStart[]) => ({
    api,
    loadEvents: async () => events,
    zoneOf: async () => "America/New_York",
    audit: vi.fn(async () => undefined),
  });

  it("updates only same-brand rooms that follow the Calendar, and only when the start changed", async () => {
    const fake = fakeRooms([
      room("follows"),
      room("already", { startsAt: "2026-12-16T01:00:00.000Z" }),
      room("manual", { countdownSource: "MANUAL" }),
      room("other-brand", { brandRef: OTHER_BRAND }),
    ]);
    const d = deps(fake.api, [event()]);
    const updated = await pushEventStart(ORG, [EVENT], "pubcommand:test", "user-1", d);
    expect(updated).toEqual(["follows"]);
    expect(fake.patches).toEqual([{ id: "follows", body: { startsAt: "2026-12-16T01:00:00.000Z" } }]);
    expect(d.audit).toHaveBeenCalledTimes(1);
    expect(d.audit).toHaveBeenCalledWith(ORG, expect.objectContaining({ actorId: "user-1", action: "rooms.start.synced", targetType: "room", targetId: "follows", metadata: { calendarEventId: EVENT, app: "rooms" } }));
  });

  it("leaves rooms alone when the event has no start time, and never throws", async () => {
    const fake = fakeRooms([room("follows")]);
    expect(await pushEventStart(ORG, [EVENT], "a", null, deps(fake.api, [event({ startTime: null })]))).toEqual([]);
    expect(fake.patches).toEqual([]);
    const down = roomsClient("a", config, vi.fn(async () => {
      throw new TypeError("fetch failed");
    }));
    await expect(pushEventStart(ORG, [EVENT], "a", null, deps(down, [event()]))).resolves.toEqual([]);
  });

  it("ignores an event of another organization", async () => {
    const fake = fakeRooms([room("follows")]);
    expect(await pushEventStart(ORG, [EVENT], "a", null, deps(fake.api, [event({ organizationId: "someone-else" })]))).toEqual([]);
    expect(fake.fetch).not.toHaveBeenCalled();
  });
});

describe("resyncAllRooms", () => {
  it("copies each linked room's event start, skipping other brands and missing events", async () => {
    const MISSING = "00000000-0000-4000-8000-0000000000e9";
    const fake = fakeRooms([
      room("follows"),
      room("same", { startsAt: "2026-12-16T01:00:00.000Z" }),
      room("wrong-brand", { brandRef: OTHER_BRAND }),
      room("missing", { calendarEventRef: MISSING }),
      room("manual", { countdownSource: "MANUAL" }),
      room("none", { countdownSource: "CALENDAR", calendarEventRef: null }),
    ]);
    const loadEvents = vi.fn(async (ids: string[]) => [event()].filter((e) => ids.includes(e.id)));
    const audit = vi.fn(async () => undefined);
    const counts = await resyncAllRooms({ api: fake.api, loadEvents, zoneOf: async () => "America/New_York", audit });
    expect(counts).toMatchObject({ configured: true, rooms: 6, linked: 4, updated: 1, unchanged: 1, skipped: 2, failed: 0 });
    expect(fake.patches).toEqual([{ id: "follows", body: { startsAt: "2026-12-16T01:00:00.000Z" } }]);
    expect(loadEvents.mock.calls[0]![0].sort()).toEqual([EVENT, MISSING].sort());
    expect(audit).toHaveBeenCalledTimes(1);
  });
});

describe("roomFollowsEvent", () => {
  it("only live rooms follow their Calendar event", () => {
    const ev = { id: EVENT, brandId: BRAND };
    expect(roomFollowsEvent({ ...room("a"), mode: "LIVE_CHAT", pendingMode: null, transitionAt: null } as never, ev)).toBe(true);
    expect(roomFollowsEvent({ ...room("b"), mode: "EVERGREEN", pendingMode: null, transitionAt: null } as never, ev)).toBe(false);
    // Switching to evergreen (3-2-1 already over) counts as evergreen.
    expect(roomFollowsEvent({ ...room("c"), mode: "LIVE_ONLY", pendingMode: "COMMUNITY", transitionAt: "2020-01-01T00:00:00Z" } as never, ev)).toBe(false);
    expect(roomFollowsEvent({ ...room("d"), brandRef: "other", mode: "LIVE_ONLY", pendingMode: null, transitionAt: null } as never, ev)).toBe(false);
  });
});
