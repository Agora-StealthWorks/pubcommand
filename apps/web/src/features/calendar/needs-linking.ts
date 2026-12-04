import { appendOrgAudit, tenantDb } from "@pubcommand/db";
import { toDay } from "../../../../../modules/editorial/dates";
import { eventGuruIds, guruNames, loadCalendarRegistry, setEventGurus } from "./registry-links";
import { matchGuru, type CalendarRegistry } from "./registry-links-core";
import { issueSavedLater, teachEventsLater, type CalendarScope, type Fail } from "./records";

/**
 * Setup → Needs linking: the review list of Calendar text that is not linked to a record yet (docs/DATA-MODEL.md
 * "Calendar events and issues"). It lists:
 * - events with guest host names (calendar_events.hosts) nobody has reviewed;
 * - issues with a typed writer (calendar_issues.writer) nobody has reviewed;
 * - issues whose publication code is none of the brand's Publication Setup publications.
 * An editor picks the right record (the name becomes a link and leaves the text) or keeps the text as typed
 * (links_reviewed_at). Nothing here creates a registry record. Every change is in the organization audit log.
 */

const MAX = 300;

export type NeedsLinkingItem =
  | { kind: "event"; id: string; title: string; day: string | null; names: { name: string; candidates: string[] }[] }
  | { kind: "issue"; id: string; title: string; day: string | null; writer: { name: string; candidates: string[]; guru: string | null } | null; unknownCode: string | null };

/** Gurus a name may mean (ambiguous matches), for the picker's "Possible matches". */
function candidates(registry: CalendarRegistry, name: string): string[] {
  const m = matchGuru(registry.gurus, name);
  return m.kind === "ambiguous" ? m.gurus.map((g) => g.id) : m.kind === "linked" ? [m.guru.id] : [];
}

export async function needsLinking(organizationId: string, brandId: string, registry?: CalendarRegistry): Promise<NeedsLinkingItem[]> {
  const db = tenantDb(organizationId);
  const [reg, events, issues, records] = await Promise.all([
    registry ?? loadCalendarRegistry(organizationId, brandId),
    db.calendarEvent.findMany({
      where: { brandId, deletedAt: null, linksReviewedAt: null, NOT: { hosts: { isEmpty: true } } },
      select: { id: true, name: true, hosts: true, eventDate: true, marketingStart: true },
      orderBy: [{ eventDate: "desc" }, { name: "asc" }],
      take: MAX,
    }),
    db.calendarIssue.findMany({
      where: { brandId, deletedAt: null, linksReviewedAt: null },
      select: { id: true, title: true, writer: true, guruId: true, publicationCode: true, mailDate: true },
      orderBy: [{ mailDate: "desc" }, { title: "asc" }],
      take: 5000,
    }),
    db.calendarPublication.findMany({ where: { brandId, deletedAt: null }, select: { code: true } }),
  ]);
  const codes = new Set(records.map((r) => r.code));
  const gurus = await guruNames(issues.map((i) => i.guruId));
  const items: NeedsLinkingItem[] = events.map((e) => ({
    kind: "event",
    id: e.id,
    title: e.name,
    day: toDay(e.eventDate ?? e.marketingStart),
    names: e.hosts.map((name) => ({ name, candidates: candidates(reg, name) })),
  }));
  for (const i of issues) {
    const writer = i.writer?.trim() ? { name: i.writer.trim(), candidates: candidates(reg, i.writer), guru: i.guruId ? (gurus.get(i.guruId) ?? null) : null } : null;
    const unknownCode = codes.has(i.publicationCode) ? null : i.publicationCode;
    if (!writer && !unknownCode) continue;
    items.push({ kind: "issue", id: i.id, title: i.title, day: toDay(i.mailDate), writer, unknownCode });
    if (items.length >= MAX * 2) break;
  }
  return items;
}

const NO_GURU = "Pick one of your organization's gurus.";

/** One guest host name of an event becomes a link to a guru of the organization (this occurrence only). */
export async function linkEventHost(scope: CalendarScope, eventId: string, name: string, guruId: string): Promise<{ ok: true } | Fail> {
  const db = tenantDb(scope.organizationId);
  const event = await db.calendarEvent.findFirst({ where: { id: eventId, brandId: scope.brandId, deletedAt: null }, select: { id: true, hosts: true } });
  if (!event) return { ok: false, error: "That event is no longer on the calendar." };
  if (!event.hosts.includes(name)) return { ok: false, error: `${name} is no longer on that event.` };
  const registry = await loadCalendarRegistry(scope.organizationId, scope.brandId);
  if (!registry.gurus.some((g) => g.id === guruId)) return { ok: false, error: NO_GURU };
  const current = (await eventGuruIds(scope.organizationId, [event.id])).get(event.id) ?? [];
  await setEventGurus(scope.organizationId, [event.id], current.includes(guruId) ? current : [...current, guruId]);
  await db.calendarEvent.updateMany({ where: { id: event.id }, data: { hosts: event.hosts.filter((h) => h !== name), updatedById: scope.actorId } });
  await appendOrgAudit(scope.organizationId, {
    actorId: scope.actorId,
    action: "calendar.event.links_changed",
    targetType: "calendar_event",
    targetId: event.id,
    metadata: { via: "needs_linking", guruId, from: "guest_host" },
  });
  teachEventsLater(scope, [event.id]);
  return { ok: true };
}

/** An issue's typed writer becomes its guru (the writer text is cleared). */
export async function linkIssueWriter(scope: CalendarScope, issueId: string, guruId: string): Promise<{ ok: true } | Fail> {
  const db = tenantDb(scope.organizationId);
  const issue = await db.calendarIssue.findFirst({ where: { id: issueId, brandId: scope.brandId, deletedAt: null }, select: { id: true, guruId: true } });
  if (!issue) return { ok: false, error: "That issue is no longer on the calendar." };
  const registry = await loadCalendarRegistry(scope.organizationId, scope.brandId);
  if (!registry.gurus.some((g) => g.id === guruId)) return { ok: false, error: NO_GURU };
  await db.calendarIssue.updateMany({ where: { id: issue.id }, data: { guruId, writer: null, updatedById: scope.actorId } });
  await appendOrgAudit(scope.organizationId, {
    actorId: scope.actorId,
    action: "calendar.issue.links_changed",
    targetType: "calendar_issue",
    targetId: issue.id,
    metadata: { via: "needs_linking", guruId, previousGuruId: issue.guruId, from: "writer" },
  });
  issueSavedLater(scope, issue.id);
  return { ok: true };
}

/** An issue whose publication code is none of the brand's publications gets one of them (by its Setup record). */
export async function linkIssuePublication(scope: CalendarScope, issueId: string, calendarPublicationId: string): Promise<{ ok: true } | Fail> {
  const db = tenantDb(scope.organizationId);
  const [issue, record] = await Promise.all([
    db.calendarIssue.findFirst({ where: { id: issueId, brandId: scope.brandId, deletedAt: null }, select: { id: true, publicationCode: true } }),
    db.calendarPublication.findFirst({ where: { id: calendarPublicationId, brandId: scope.brandId, deletedAt: null }, select: { id: true, code: true } }),
  ]);
  if (!issue) return { ok: false, error: "That issue is no longer on the calendar." };
  if (!record) return { ok: false, error: "Pick one of this brand's publications." };
  // A list of the old publication is not a list of the new one.
  await db.calendarIssue.updateMany({ where: { id: issue.id }, data: { publicationCode: record.code, listId: null, updatedById: scope.actorId } });
  await appendOrgAudit(scope.organizationId, {
    actorId: scope.actorId,
    action: "calendar.issue.links_changed",
    targetType: "calendar_issue",
    targetId: issue.id,
    metadata: { via: "needs_linking", calendarPublicationId: record.id, from: "publication_code" },
  });
  issueSavedLater(scope, issue.id);
  return { ok: true };
}

/** Keep the leftover text as typed: the record leaves the review list until its text changes. */
export async function keepAsTyped(scope: CalendarScope, kind: "event" | "issue", id: string): Promise<{ ok: true } | Fail> {
  const db = tenantDb(scope.organizationId);
  const where = { id, brandId: scope.brandId, deletedAt: null };
  const done = kind === "event" ? await db.calendarEvent.updateMany({ where, data: { linksReviewedAt: new Date() } }) : await db.calendarIssue.updateMany({ where, data: { linksReviewedAt: new Date() } });
  if (!done.count) return { ok: false, error: `That ${kind} is no longer on the calendar.` };
  await appendOrgAudit(scope.organizationId, { actorId: scope.actorId, action: `calendar.${kind}.links_kept`, targetType: `calendar_${kind}`, targetId: id, metadata: { via: "needs_linking" } });
  return { ok: true };
}
