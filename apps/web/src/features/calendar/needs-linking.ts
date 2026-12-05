import { appendOrgAudit, tenantDb } from "@pubcommand/db";
import { toDay } from "../../../../../modules/editorial/dates";
import { eventGuruIds, guruNames, loadCalendarRegistry, setEventGurus } from "./registry-links";
import { matchGuru, resolveGuruChoice, setupPublicationLabel, type CalendarRegistry } from "./registry-links-core";
import { issueSavedLater, teachEventsLater, type CalendarScope, type Fail } from "./records";

/**
 * Settings → Calendar → Needs linking: the review list of Calendar text that is not linked to a record yet (docs/DATA-MODEL.md
 * "Calendar events and issues"). It lists:
 * - events with guest host names (calendar_events.hosts) nobody has reviewed;
 * - issues with a typed writer (calendar_issues.writer) nobody has reviewed;
 * - issues whose publication code is none of the brand's Publication Setup publications.
 * An editor picks the right record (the name becomes a link and leaves the text), keeps a name as typed
 * (links_reviewed_at), or ignores an unknown publication code (ignored_publication_code: only that row, only while the
 * issue keeps that code). Nothing here creates a registry record. Every change is in the organization audit log.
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

/** The rows that may need linking: events with unreviewed guest hosts, issues with an unreviewed writer or an unknown, not ignored, publication code. */
async function pendingRows(organizationId: string, brandId: string) {
  const db = tenantDb(organizationId);
  const records = await db.calendarPublication.findMany({ where: { brandId, deletedAt: null }, select: { code: true } });
  const codes = records.map((r) => r.code);
  const [events, issueRows] = await Promise.all([
    db.calendarEvent.findMany({
      where: { brandId, deletedAt: null, linksReviewedAt: null, NOT: { hosts: { isEmpty: true } } },
      select: { id: true, name: true, hosts: true, eventDate: true, marketingStart: true },
      orderBy: [{ eventDate: "desc" }, { name: "asc" }],
      take: MAX,
    }),
    db.calendarIssue.findMany({
      // Items a publishing schedule put on the Calendar are left out: their writer comes from the Publication Setup
      // editor, so an unmatched writer is fixed there (link the editor to its guru), not item by item.
      where: { brandId, deletedAt: null, schedulePublicationId: null, OR: [{ linksReviewedAt: null, writer: { not: null } }, { publicationCode: { notIn: codes } }] },
      select: { id: true, title: true, writer: true, guruId: true, publicationCode: true, ignoredPublicationCode: true, linksReviewedAt: true, mailDate: true },
      orderBy: [{ mailDate: "desc" }, { title: "asc" }],
      take: 5000,
    }),
  ]);
  const known = new Set(codes);
  const issues = issueRows
    .map((i) => ({
      ...i,
      writerText: !i.linksReviewedAt && i.writer?.trim() ? i.writer.trim() : null,
      unknownCode: !known.has(i.publicationCode) && i.ignoredPublicationCode !== i.publicationCode ? i.publicationCode : null,
    }))
    .filter((i) => i.writerText || i.unknownCode)
    .slice(0, MAX);
  return { events: events.filter((e) => e.hosts.some((h) => h.trim())), issues };
}

/** How many events and issues are on Needs linking (the count on its Settings → Calendar tab). */
export async function needsLinkingCount(organizationId: string, brandId: string): Promise<number> {
  const { events, issues } = await pendingRows(organizationId, brandId);
  return events.length + issues.length;
}

export async function needsLinking(organizationId: string, brandId: string, registry?: CalendarRegistry): Promise<NeedsLinkingItem[]> {
  const [reg, { events, issues }] = await Promise.all([registry ?? loadCalendarRegistry(organizationId, brandId), pendingRows(organizationId, brandId)]);
  const gurus = await guruNames(issues.map((i) => i.guruId));
  const items: NeedsLinkingItem[] = events.map((e) => ({
    kind: "event",
    id: e.id,
    title: e.name,
    day: toDay(e.eventDate ?? e.marketingStart),
    names: e.hosts.filter((h) => h.trim()).map((name) => ({ name, candidates: candidates(reg, name) })),
  }));
  for (const i of issues) {
    const writer = i.writerText ? { name: i.writerText, candidates: candidates(reg, i.writerText), guru: i.guruId ? (gurus.get(i.guruId) ?? null) : null } : null;
    items.push({ kind: "issue", id: i.id, title: i.title, day: toDay(i.mailDate), writer, unknownCode: i.unknownCode });
  }
  return items;
}

const NO_GURU = "Pick one of your organization's gurus.";

/** One guest host name of an event becomes a link to a guru of the organization (this occurrence only). guru: its id or its picker label. */
export async function linkEventHost(scope: CalendarScope, eventId: string, name: string, guru: string): Promise<{ ok: true } | Fail> {
  const db = tenantDb(scope.organizationId);
  const event = await db.calendarEvent.findFirst({ where: { id: eventId, brandId: scope.brandId, deletedAt: null }, select: { id: true, hosts: true } });
  if (!event) return { ok: false, error: "That event is no longer on the calendar." };
  if (!event.hosts.includes(name)) return { ok: false, error: `${name} is no longer on that event.` };
  const registry = await loadCalendarRegistry(scope.organizationId, scope.brandId);
  const guruId = resolveGuruChoice(registry, guru);
  if (!guruId) return { ok: false, error: NO_GURU };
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

/** An issue's typed writer becomes its guru (the writer text is cleared). guru: its id or its picker label. */
export async function linkIssueWriter(scope: CalendarScope, issueId: string, guru: string): Promise<{ ok: true } | Fail> {
  const db = tenantDb(scope.organizationId);
  const issue = await db.calendarIssue.findFirst({ where: { id: issueId, brandId: scope.brandId, deletedAt: null }, select: { id: true, guruId: true } });
  if (!issue) return { ok: false, error: "That issue is no longer on the calendar." };
  const registry = await loadCalendarRegistry(scope.organizationId, scope.brandId);
  const guruId = resolveGuruChoice(registry, guru);
  if (!guruId) return { ok: false, error: NO_GURU };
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

/** An issue whose publication code is none of the brand's publications gets one of them. publication: its Setup record id, its picker label ("XAI · Name") or its code. */
export async function linkIssuePublication(scope: CalendarScope, issueId: string, publication: string): Promise<{ ok: true } | Fail> {
  const db = tenantDb(scope.organizationId);
  const wanted = publication.trim();
  const [issue, records] = await Promise.all([
    db.calendarIssue.findFirst({ where: { id: issueId, brandId: scope.brandId, deletedAt: null }, select: { id: true, publicationCode: true } }),
    db.calendarPublication.findMany({ where: { brandId: scope.brandId, deletedAt: null }, select: { id: true, code: true, name: true } }),
  ]);
  const record = records.find((r) => r.id === wanted.toLowerCase() || setupPublicationLabel(r).toLowerCase() === wanted.toLowerCase() || r.code.toLowerCase() === wanted.toLowerCase()) ?? null;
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

/**
 * An unknown publication code is left as it is: the row leaves the review list while the issue keeps that code (the
 * issue page still says the code is unknown). Names on the same issue stay on the list.
 */
export async function ignoreUnknownCode(scope: CalendarScope, issueId: string): Promise<{ ok: true } | Fail> {
  const db = tenantDb(scope.organizationId);
  const issue = await db.calendarIssue.findFirst({ where: { id: issueId, brandId: scope.brandId, deletedAt: null }, select: { id: true, publicationCode: true } });
  if (!issue) return { ok: false, error: "That issue is no longer on the calendar." };
  await db.calendarIssue.updateMany({ where: { id: issue.id }, data: { ignoredPublicationCode: issue.publicationCode } });
  await appendOrgAudit(scope.organizationId, {
    actorId: scope.actorId,
    action: "calendar.issue.code_ignored",
    targetType: "calendar_issue",
    targetId: issue.id,
    metadata: { via: "needs_linking", publicationCode: issue.publicationCode },
  });
  return { ok: true };
}

/** Keep the leftover names as typed (guest hosts, a writer who is not a guru): the record leaves the review list until those names change. An unknown publication code is not hidden by this (ignoreUnknownCode). */
export async function keepAsTyped(scope: CalendarScope, kind: "event" | "issue", id: string): Promise<{ ok: true } | Fail> {
  const db = tenantDb(scope.organizationId);
  const where = { id, brandId: scope.brandId, deletedAt: null };
  const done = kind === "event" ? await db.calendarEvent.updateMany({ where, data: { linksReviewedAt: new Date() } }) : await db.calendarIssue.updateMany({ where, data: { linksReviewedAt: new Date() } });
  if (!done.count) return { ok: false, error: `That ${kind} is no longer on the calendar.` };
  await appendOrgAudit(scope.organizationId, { actorId: scope.actorId, action: `calendar.${kind}.links_kept`, targetType: `calendar_${kind}`, targetId: id, metadata: { via: "needs_linking" } });
  return { ok: true };
}
