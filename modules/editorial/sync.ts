/**
 * Calendar sync, the pure parts: what a calendar item looks like outside PubCommand (a SyncEntry), the
 * subscribe (ICS, RFC 5545) feed, and the plan that turns "what should be there" plus "what we sent before"
 * into creates, updates and deletes for a Microsoft 365 or Google calendar. No database, no network.
 * The app side is apps/web/src/features/calendar/sync.
 */
import { createHash } from "node:crypto";
import { itemCategoryLabel } from "./categories";
import { addDays, diffDays, isDay } from "./dates";

/** The Calendar's time zone: times on events are US Eastern. */
export const CALENDAR_TIME_ZONE = "America/New_York";
/** Microsoft Graph wants a Windows time zone name. */
export const GRAPH_TIME_ZONE = "Eastern Standard Time";

export type SyncKind = "event" | "issue" | "launch";

/** One calendar item as other calendars see it. Days are "YYYY-MM-DD"; times "HH:MM" in US Eastern. */
export type SyncEntry = {
  /** "event:<id>", "issue:<id>" or "launch:<id>": stable for the item's whole life. */
  key: string;
  kind: SyncKind;
  title: string;
  description: string;
  url: string | null;
  startDay: string;
  /** Last day, inclusive. */
  endDay: string;
  /** Null = an all-day item. */
  startTime: string | null;
  endTime: string | null;
  updatedAt: Date | null;
};

const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

// ── calendar rows → entries ─────────────────────────────────────────────────

type Line = [label: string, value: string | null | undefined];

function lines(rows: Line[]): string {
  return rows
    .filter(([, value]) => value && value.trim())
    .map(([label, value]) => (label ? `${label}: ${value!.trim()}` : value!.trim()))
    .join("\n");
}

export type EventSource = {
  id: string;
  name: string;
  eventType: string | null;
  format: string | null;
  stage: string;
  hosts: string[];
  eventDate: string | null;
  eventEnd: string | null;
  startTime: string | null;
  endTime: string | null;
  updatedAt: Date | null;
};

/** A live event's own days (marketing windows stay in PubCommand). Null when it has no event date yet. */
export function eventEntry(e: EventSource, brandName: string, url: string | null): SyncEntry | null {
  if (!isDay(e.eventDate)) return null;
  const endDay = isDay(e.eventEnd) && e.eventEnd >= e.eventDate ? e.eventEnd : e.eventDate;
  const startTime = e.startTime && TIME.test(e.startTime) ? e.startTime : null;
  const endTime = startTime && e.endTime && TIME.test(e.endTime) ? e.endTime : null;
  return {
    key: `event:${e.id}`,
    kind: "event",
    title: e.name,
    description: lines([
      ["Brand", brandName],
      ["Event type", e.eventType],
      ["Format", e.format],
      ["Hosts", e.hosts.join(", ")],
      ["Stage", e.stage],
    ]),
    url,
    startDay: e.eventDate,
    endDay,
    startTime,
    endTime,
    updatedAt: e.updatedAt,
  };
}

export type IssueSource = { id: string; title: string; publicationCode: string; mailDate: string | null; status: string; issueType: string | null; writer: string | null; updatedAt: Date | null };

/** An issue on its mail date (all day). Its body and subject lines stay in PubCommand. */
export function issueEntry(i: IssueSource, brandName: string, url: string | null): SyncEntry | null {
  if (!isDay(i.mailDate)) return null;
  return {
    key: `issue:${i.id}`,
    kind: "issue",
    title: i.publicationCode ? `${i.publicationCode}: ${i.title}` : i.title,
    description: lines([
      ["Brand", brandName],
      ["Publication", i.publicationCode],
      ["Status", i.status],
      // Only an Update or Livestream says so: an Issue is the usual kind (and synced events keep their text).
      ["Type", i.issueType && i.issueType !== "issue" ? itemCategoryLabel(i.issueType) : null],
      ["Writer", i.writer],
    ]),
    url,
    startDay: i.mailDate,
    endDay: i.mailDate,
    startTime: null,
    endTime: null,
    updatedAt: i.updatedAt,
  };
}

/** A promo launch date. By name only: no copy, drafts or notes ever leave PubCommand. */
export type LaunchSource = { id: string; name: string; publicationCode: string | null; launchDate: string | null; estimated: boolean; updatedAt: Date | null };

export function launchEntry(l: LaunchSource, brandName: string, url: string | null): SyncEntry | null {
  if (!isDay(l.launchDate)) return null;
  return {
    key: `launch:${l.id}`,
    kind: "launch",
    title: `Promo launch: ${l.name}${l.estimated ? " (est.)" : ""}`,
    description: lines([
      ["Brand", brandName],
      ["Publication", l.publicationCode],
      ["", l.estimated ? "The launch date is an estimate." : null],
    ]),
    url,
    startDay: l.launchDate,
    endDay: l.launchDate,
    startTime: null,
    endTime: null,
    updatedAt: l.updatedAt,
  };
}

/** Sorted by day, then title, so feeds and syncs are stable. */
export function sortEntries(entries: SyncEntry[]): SyncEntry[] {
  return [...entries].sort((a, b) => a.startDay.localeCompare(b.startDay) || (a.startTime ?? "").localeCompare(b.startTime ?? "") || a.key.localeCompare(b.key));
}

// ── times ───────────────────────────────────────────────────────────────────

function minutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number) as [number, number];
  return h * 60 + m;
}

function hhmm(total: number): string {
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

/**
 * Start and end of a timed entry as local (US Eastern) day + time. No end time, or an end that is not after the
 * start, means one hour long.
 */
export function timedSpan(entry: SyncEntry): { start: { day: string; time: string }; end: { day: string; time: string } } | null {
  if (!entry.startTime) return null;
  const start = { day: entry.startDay, time: entry.startTime };
  if (entry.endTime) {
    const endAt = diffDays(entry.startDay, entry.endDay) * 1440 + minutes(entry.endTime);
    if (endAt > minutes(entry.startTime)) return { start, end: { day: entry.endDay, time: entry.endTime } };
  }
  const later = minutes(entry.startTime) + 60;
  return { start, end: later >= 1440 ? { day: addDays(entry.startDay, 1), time: hhmm(later - 1440) } : { day: entry.startDay, time: hhmm(later) } };
}

// ── ICS (RFC 5545) ──────────────────────────────────────────────────────────

/** TEXT value escaping (RFC 5545 3.3.11): backslash, semicolon, comma, newline. */
export function escapeText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n|\r|\n/g, "\\n");
}

/**
 * Fold a content line at 75 octets (RFC 5545 3.1): continuation lines start with one space. Never splits a
 * UTF-8 character.
 */
export function foldLine(line: string): string {
  const out: string[] = [];
  let current = "";
  let size = 0;
  let limit = 75;
  for (const char of line) {
    const bytes = Buffer.byteLength(char, "utf8");
    if (size + bytes > limit) {
      out.push(current);
      current = "";
      size = 0;
      // The leading space of a continuation line counts toward its 75 octets.
      limit = 74;
    }
    current += char;
    size += bytes;
  }
  out.push(current);
  return out.join("\r\n ");
}

function icsDay(day: string): string {
  return day.replace(/-/g, "");
}

function icsLocal(day: string, time: string): string {
  return `${icsDay(day)}T${time.replace(":", "")}00`;
}

function icsUtc(date: Date): string {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

/** The stable UID of an item: the same item always has the same UID, in every feed. */
export function entryUid(key: string): string {
  return `${key.replace(":", "-")}@calendar.pubcommand`;
}

const VTIMEZONE = [
  "BEGIN:VTIMEZONE",
  `TZID:${CALENDAR_TIME_ZONE}`,
  `X-LIC-LOCATION:${CALENDAR_TIME_ZONE}`,
  "BEGIN:DAYLIGHT",
  "TZOFFSETFROM:-0500",
  "TZOFFSETTO:-0400",
  "TZNAME:EDT",
  "DTSTART:19700308T020000",
  "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU",
  "END:DAYLIGHT",
  "BEGIN:STANDARD",
  "TZOFFSETFROM:-0400",
  "TZOFFSETTO:-0500",
  "TZNAME:EST",
  "DTSTART:19701101T020000",
  "RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU",
  "END:STANDARD",
  "END:VTIMEZONE",
];

const CATEGORY: Record<SyncKind, string> = { event: "Event", issue: "Issue", launch: "Promo launch" };

/** The text other calendars show under an item. */
export function entryNotes(entry: SyncEntry): string {
  return [entry.description, entry.url ? `Open in PubCommand: ${entry.url}` : ""].filter(Boolean).join("\n\n");
}

export function renderIcs(input: { name: string; entries: SyncEntry[]; now?: Date }): string {
  const now = input.now ?? new Date();
  const out: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//PubCommand//Calendar//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeText(input.name)}`,
    `X-WR-TIMEZONE:${CALENDAR_TIME_ZONE}`,
    // Ask calendar apps to check back hourly (Outlook and Apple honour these; Google refreshes on its own schedule).
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
    "X-PUBLISHED-TTL:PT1H",
    ...VTIMEZONE,
  ];
  for (const entry of sortEntries(input.entries)) {
    out.push("BEGIN:VEVENT", `UID:${entryUid(entry.key)}`, `DTSTAMP:${icsUtc(now)}`);
    const span = timedSpan(entry);
    if (span) {
      out.push(`DTSTART;TZID=${CALENDAR_TIME_ZONE}:${icsLocal(span.start.day, span.start.time)}`, `DTEND;TZID=${CALENDAR_TIME_ZONE}:${icsLocal(span.end.day, span.end.time)}`);
    } else {
      // All-day: DTEND is the day after the last day (exclusive).
      out.push(`DTSTART;VALUE=DATE:${icsDay(entry.startDay)}`, `DTEND;VALUE=DATE:${icsDay(addDays(entry.endDay, 1))}`);
    }
    out.push(`SUMMARY:${escapeText(entry.title)}`);
    const notes = entryNotes(entry);
    if (notes) out.push(`DESCRIPTION:${escapeText(notes)}`);
    if (entry.url) out.push(`URL:${entry.url}`);
    out.push(`CATEGORIES:${escapeText(CATEGORY[entry.kind])}`, "TRANSP:TRANSPARENT");
    if (entry.updatedAt) out.push(`LAST-MODIFIED:${icsUtc(entry.updatedAt)}`);
    out.push("END:VEVENT");
  }
  out.push("END:VCALENDAR");
  return `${out.map(foldLine).join("\r\n")}\r\n`;
}

// ── direct sync: the plan ───────────────────────────────────────────────────

/** Bump when what is sent to Microsoft or Google changes shape, so every item is re-sent once. */
const PAYLOAD_VERSION = 1;

/** Hash of everything another calendar shows for an entry. A changed hash means "update the remote event". */
export function contentHash(entry: SyncEntry): string {
  const shown = [PAYLOAD_VERSION, entry.title, entry.description, entry.url, entry.startDay, entry.endDay, entry.startTime, entry.endTime];
  return createHash("sha256").update(JSON.stringify(shown)).digest("hex").slice(0, 32);
}

/** What was sent before for one item (calendar_sync_items). */
export type SyncMapping = { itemKey: string; remoteId: string; contentHash: string; endsOn: string };

export type SyncPlan = {
  creates: SyncEntry[];
  updates: { entry: SyncEntry; remoteId: string }[];
  deletes: SyncMapping[];
  /** Items already up to date. */
  unchanged: number;
  /** Mappings of items that ended before the window: their remote events stay as they are. */
  kept: number;
  /** Changes left for the next run (over the per-run limit). */
  deferred: number;
};

/**
 * Decide what to send. `entries` is everything that should be in the remote calendar inside the window
 * (windowStart onward). A mapping with no entry is deleted, unless it ended before the window: past items
 * drop out of what we read, not out of people's calendars. At most `limit` changes per run, deletes first,
 * then the nearest dates.
 */
export function planSync(entries: SyncEntry[], mappings: SyncMapping[], windowStart: string, limit = 200): SyncPlan {
  const byKey = new Map(mappings.map((m) => [m.itemKey, m]));
  const wanted = new Set<string>();
  const creates: SyncEntry[] = [];
  const updates: { entry: SyncEntry; remoteId: string }[] = [];
  let unchanged = 0;
  for (const entry of sortEntries(entries)) {
    if (wanted.has(entry.key)) continue;
    wanted.add(entry.key);
    const mapping = byKey.get(entry.key);
    if (!mapping) creates.push(entry);
    else if (mapping.contentHash !== contentHash(entry)) updates.push({ entry, remoteId: mapping.remoteId });
    else unchanged += 1;
  }
  const deletes: SyncMapping[] = [];
  let kept = 0;
  for (const mapping of mappings) {
    if (wanted.has(mapping.itemKey)) continue;
    if (mapping.endsOn < windowStart) kept += 1;
    else deletes.push(mapping);
  }
  // Nearest dates first, so this week's changes never wait behind next year's.
  const changes = [...updates.map((u) => ({ day: u.entry.startDay, u })), ...creates.map((c) => ({ day: c.startDay, c }))].sort((a, b) => a.day.localeCompare(b.day));
  const room = Math.max(0, limit - deletes.length);
  const taken = changes.slice(0, room);
  const plannedDeletes = deletes.slice(0, limit);
  return {
    creates: taken.flatMap((x) => ("c" in x && x.c ? [x.c] : [])),
    updates: taken.flatMap((x) => ("u" in x && x.u ? [x.u] : [])),
    deletes: plannedDeletes,
    unchanged,
    kept,
    deferred: changes.length - taken.length + (deletes.length - plannedDeletes.length),
  };
}

// ── provider payloads ───────────────────────────────────────────────────────

/** A Google Calendar API v3 event resource. */
export function googleEventBody(entry: SyncEntry) {
  const span = timedSpan(entry);
  const when = span
    ? {
        start: { dateTime: `${span.start.day}T${span.start.time}:00`, timeZone: CALENDAR_TIME_ZONE },
        end: { dateTime: `${span.end.day}T${span.end.time}:00`, timeZone: CALENDAR_TIME_ZONE },
      }
    : { start: { date: entry.startDay }, end: { date: addDays(entry.endDay, 1) } };
  return {
    summary: entry.title,
    description: entryNotes(entry),
    ...when,
    // Also brings back an event someone deleted in Google (deleted events keep their id, as "cancelled").
    status: "confirmed",
    transparency: "transparent",
    ...(entry.url ? { source: { title: "PubCommand", url: entry.url } } : {}),
    extendedProperties: { private: { pubcommandKey: entry.key } },
  };
}

/** A Microsoft Graph v1.0 event resource. */
export function graphEventBody(entry: SyncEntry) {
  const span = timedSpan(entry);
  const start = span ? `${span.start.day}T${span.start.time}:00` : `${entry.startDay}T00:00:00`;
  const end = span ? `${span.end.day}T${span.end.time}:00` : `${addDays(entry.endDay, 1)}T00:00:00`;
  return {
    subject: entry.title,
    body: { contentType: "text", content: entryNotes(entry) },
    start: { dateTime: start, timeZone: GRAPH_TIME_ZONE },
    end: { dateTime: end, timeZone: GRAPH_TIME_ZONE },
    isAllDay: !span,
    showAs: "free",
    isReminderOn: false,
    categories: [],
  };
}
