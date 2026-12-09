import { appendOrgAudit, rawPrisma, tenantDb } from "@pubcommand/db";
import { after } from "next/server";
import { safeZone, zonedLocalToUtc } from "../../../../../modules/miniblog/time";
import { roomModeNow } from "../../../../../modules/rooms/rooms";
import { roomsClient, roomsConfig, type RemoteRoom, type RoomsClient } from "./client";

/**
 * A Webinar Rooms room's countdown can follow a PubCommand Calendar event (countdownSource CALENDAR).
 * The Calendar event is the one record of the start; the room keeps `startsAt` only as a cache, with
 * the event's id (`calendarEventRef`) beside it. This file copies the event's start into those rooms:
 * right after an event is saved (pushEventStart, run after the response) and every night (resyncAllRooms).
 * A room only follows an event of its own brand (room.brandRef = event.brandId).
 */

export type EventStart = { id: string; organizationId: string; brandId: string; eventDate: Date | null; startTime: string | null };

/** The event's start (its date and "HH:MM" start time, wall clock in `zone`) as an ISO time; null without a date or a time. */
export function calendarStartIso(eventDate: Date | null, startTime: string | null, zone: string): string | null {
  if (!eventDate || Number.isNaN(eventDate.getTime()) || !startTime) return null;
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime)) return null;
  // eventDate is a @db.Date: midnight UTC of the calendar day.
  const day = eventDate.toISOString().slice(0, 10);
  return zonedLocalToUtc(`${day}T${startTime}`, safeZone(zone))?.toISOString() ?? null;
}

/** Does this room follow this event (same brand, countdown from the Calendar)? */
export function roomFollowsEvent(
  room: Pick<RemoteRoom, "brandRef" | "countdownSource" | "calendarEventRef"> & Partial<Pick<RemoteRoom, "mode" | "pendingMode" | "transitionAt">>,
  event: Pick<EventStart, "id" | "brandId">,
): boolean {
  // Only live rooms count down to a show: an evergreen or community room keeps the old setting but ignores it.
  if (room.mode) {
    const { mode, switchingTo } = roomModeNow({ mode: room.mode, pendingMode: room.pendingMode ?? null, transitionAt: room.transitionAt ?? null });
    const target = switchingTo ?? mode;
    if (target !== "LIVE_CHAT" && target !== "LIVE_ONLY") return false;
  }
  return room.countdownSource === "CALENDAR" && room.calendarEventRef === event.id && room.brandRef === event.brandId;
}

function sameInstant(a: string | null | undefined, b: string): boolean {
  if (!a) return false;
  const t = new Date(a).getTime();
  return !Number.isNaN(t) && t === new Date(b).getTime();
}

type PushDeps = {
  api?: RoomsClient;
  loadEvents?: (organizationId: string, ids: string[]) => Promise<EventStart[]>;
  zoneOf?: (organizationId: string) => Promise<string>;
  audit?: typeof appendOrgAudit;
};

/** The organization's time zone (org settings), as Rooms pages use it (roomsZone in ./server). */
async function orgZone(organizationId: string): Promise<string> {
  const settings = await tenantDb(organizationId).orgSettings.findUnique({ where: { organizationId }, select: { timezone: true } });
  return safeZone(settings?.timezone);
}

async function loadOrgEvents(organizationId: string, ids: string[]): Promise<EventStart[]> {
  return tenantDb(organizationId).calendarEvent.findMany({
    where: { id: { in: ids }, deletedAt: null },
    select: { id: true, organizationId: true, brandId: true, eventDate: true, startTime: true },
  });
}

/**
 * Copy these events' starts into the rooms that follow them. Does nothing when Rooms is not set up.
 * Never throws: a failure is logged and the next room or event goes on. An event with no date or no
 * start time leaves its rooms' countdowns as they are. Returns the ids of the rooms it changed.
 */
export async function pushEventStart(organizationId: string, eventIds: string[], actor = "pubcommand:calendar", actorId: string | null = null, deps: PushDeps = {}): Promise<string[]> {
  const updated: string[] = [];
  try {
    const config = deps.api ? null : roomsConfig();
    const api = deps.api ?? (config ? roomsClient(actor, config) : null);
    if (!api) return updated;
    const ids = [...new Set(eventIds)].slice(0, 30);
    if (!ids.length) return updated;
    const events = await (deps.loadEvents ?? loadOrgEvents)(organizationId, ids);
    const zone = await (deps.zoneOf ?? orgZone)(organizationId);
    const audit = deps.audit ?? appendOrgAudit;
    for (const event of events) {
      if (event.organizationId !== organizationId) continue;
      const startsAt = calendarStartIso(event.eventDate, event.startTime, zone);
      if (!startsAt) continue;
      let rooms: RemoteRoom[];
      try {
        rooms = await api.roomsForEvent(event.id);
      } catch (error) {
        console.error("[rooms] calendar sync: listing rooms failed", event.id, error);
        continue;
      }
      for (const room of rooms) {
        if (!roomFollowsEvent(room, event) || sameInstant(room.startsAt, startsAt)) continue;
        try {
          await api.updateRoom(room.id, { startsAt });
          updated.push(room.id);
          await audit(organizationId, { actorId, action: "rooms.start.synced", targetType: "room", targetId: room.id, metadata: { calendarEventId: event.id, app: "rooms" } });
        } catch (error) {
          console.error("[rooms] calendar sync: updating room failed", room.id, error);
        }
      }
    }
  } catch (error) {
    console.error("[rooms] calendar sync failed", error);
  }
  return updated;
}

/** pushEventStart after the response (off the request's critical path); runs straight away outside a request. */
export function pushEventStartLater(organizationId: string, eventIds: string[], actorId: string | null = null): void {
  if (!eventIds.length || !roomsConfig()) return;
  const run = () => pushEventStart(organizationId, eventIds, actorId ? `pubcommand:${actorId}` : "pubcommand:calendar", actorId).then(() => undefined);
  try {
    after(run);
  } catch {
    void run();
  }
}

type ResyncDeps = {
  api?: RoomsClient;
  loadEvents?: (ids: string[]) => Promise<EventStart[]>;
  zoneOf?: (organizationId: string) => Promise<string>;
  audit?: typeof appendOrgAudit;
};

async function loadAnyEvents(ids: string[]): Promise<EventStart[]> {
  return rawPrisma().calendarEvent.findMany({
    where: { id: { in: ids }, deletedAt: null },
    select: { id: true, organizationId: true, brandId: true, eventDate: true, startTime: true },
  });
}

async function zoneFromSettings(organizationId: string): Promise<string> {
  const settings = await rawPrisma().orgSettings.findUnique({ where: { organizationId }, select: { timezone: true } });
  return safeZone(settings?.timezone);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Every room that follows a Calendar event gets that event's current start (the nightly job). */
export async function resyncAllRooms(deps: ResyncDeps = {}) {
  const counts = { configured: true, rooms: 0, linked: 0, updated: 0, unchanged: 0, skipped: 0, failed: 0 };
  const config = deps.api ? null : roomsConfig();
  const api = deps.api ?? (config ? roomsClient("pubcommand:calendar-sync", config) : null);
  if (!api) return { ...counts, configured: false };
  const rooms = await api.allRooms();
  counts.rooms = rooms.length;
  const linked = rooms.filter((r) => r.countdownSource === "CALENDAR" && r.calendarEventRef);
  counts.linked = linked.length;
  const ids = [...new Set(linked.map((r) => r.calendarEventRef!).filter((id) => UUID.test(id)))];
  const events = new Map<string, EventStart>();
  for (let i = 0; i < ids.length; i += 500) {
    for (const e of await (deps.loadEvents ?? loadAnyEvents)(ids.slice(i, i + 500))) events.set(e.id, e);
  }
  const zones = new Map<string, string>();
  const zoneOf = deps.zoneOf ?? zoneFromSettings;
  const audit = deps.audit ?? appendOrgAudit;
  for (const room of linked) {
    const event = events.get(room.calendarEventRef!);
    if (!event || !roomFollowsEvent(room, event)) {
      counts.skipped++;
      continue;
    }
    if (!zones.has(event.organizationId)) zones.set(event.organizationId, await zoneOf(event.organizationId));
    const startsAt = calendarStartIso(event.eventDate, event.startTime, zones.get(event.organizationId)!);
    if (!startsAt) {
      counts.skipped++;
      continue;
    }
    if (sameInstant(room.startsAt, startsAt)) {
      counts.unchanged++;
      continue;
    }
    try {
      await api.updateRoom(room.id, { startsAt });
      counts.updated++;
      await audit(event.organizationId, { actorId: null, action: "rooms.start.synced", targetType: "room", targetId: room.id, metadata: { calendarEventId: event.id, app: "rooms", nightly: true } });
    } catch (error) {
      counts.failed++;
      console.error("[rooms] nightly calendar sync: updating room failed", room.id, error);
    }
  }
  return counts;
}

/** The brand's rooms whose countdown follows this event, for the event page; [] when Rooms is off or unreachable. */
export async function roomsFollowingEvent(eventId: string, brandId: string): Promise<{ id: string; title: string }[]> {
  const config = roomsConfig();
  if (!config) return [];
  try {
    // The event page waits on this: give up after 1.5 s rather than stall it when Webinar Rooms is slow.
    const rooms = await Promise.race([
      roomsClient("pubcommand:calendar", config).roomsForEvent(eventId),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), 1500)),
    ]);
    return rooms.filter((r) => roomFollowsEvent(r, { id: eventId, brandId })).map((r) => ({ id: r.id, title: r.title }));
  } catch {
    return [];
  }
}
