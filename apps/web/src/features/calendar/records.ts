import { appendOrgAudit, rawPrisma, tenantDb, withOrgContext } from "@pubcommand/db";
import { after } from "next/server";
import { itemTypeOf, parseItemType } from "../../../../../modules/editorial/categories";
import { isDay } from "../../../../../modules/editorial/dates";
import { acceptOption, type OptionLists } from "../../../../../modules/editorial/options";
import { normalizeScope, type SeriesScope } from "../../../../../modules/editorial/recurrence";
import { validateEventDates } from "../../../../../modules/editorial/stages";
import { resolveRestrictions } from "../../../../../modules/editorial/restrictions";
import { parseTickers } from "../../../../../modules/editorial/tickers";
import { type TrashKind } from "../../../../../modules/editorial/trash";
import { field, int, list, money, optional, time, url } from "./context";
import { createEvent, deleteEvent, parseRepeat, updateEvent, type EventInput } from "./events";
import { loadOptions } from "./options";
import { projectTitle } from "../promo-projects/data";
import { teachEvent, teachIssue } from "./teach";
import { restoreFromTrash } from "./trash";
import { eventGuruIds, loadCalendarRegistry, setEventGurus } from "./registry-links";
import { pickEventLinks, pickIssueLinks, registryPublicationOf, reviewedAfterSave } from "./registry-links-core";
import { syncCalendarsSoon } from "./sync/soon";
import { issueRestrictionIds, loadRestrictions, writeIssueRestrictions } from "./restrictions";
import { syncScheduleFeedSafely } from "./schedule-feed";
import { pushEventStartLater } from "../rooms/calendar-sync";

/**
 * The calendar's event and issue saves, shared by its server actions (features/calendar/actions.ts,
 * settings-actions.ts) and the AI agents' calendar tools (features/agents/calendar-tools.ts). Each takes the brand
 * it works in and the form fields, checks them the same way, writes, logs to the audit log and teaches the Brain
 * after the response. The caller has already checked editorial.write in that brand and that the record it passes
 * belongs to it. Promo projects are saved by features/promo-projects/records.ts.
 */

export type CalendarScope = { organizationId: string; brandId: string; actorId: string };
export type Fail = { ok: false; error: string };

type Row = NonNullable<Awaited<ReturnType<ReturnType<typeof tenantDb>["calendarEvent"]["findFirst"]>>>;
type IssueRow = NonNullable<Awaited<ReturnType<ReturnType<typeof tenantDb>["calendarIssue"]["findFirst"]>>>;

function day(formData: FormData, key: string): string | null {
  const value = field(formData, key, 10);
  return isDay(value) ? value : null;
}

// ── form fields → records ───────────────────────────────────────────────────

export function eventInputFrom(formData: FormData, options: OptionLists | null, current: string | null = null): EventInput {
  const stage = field(formData, "stage", 60);
  return {
    name: field(formData, "name", 200),
    eventType: optional(formData, "eventType", 80),
    format: optional(formData, "format", 80),
    stage: options ? acceptOption("event.stage", stage, options, current, options["event.stage"][0] ?? "Idea") : stage || "Idea",
    marketingStart: day(formData, "marketingStart"),
    eventDate: day(formData, "eventDate"),
    eventEnd: day(formData, "eventEnd"),
    marketingEnd: day(formData, "marketingEnd"),
    startTime: time(formData, "startTime"),
    endTime: time(formData, "endTime"),
    channels: list(formData, "channels"),
    hosts: list(formData, "hosts"),
    offer: optional(formData, "offer", 300),
    promoCode: optional(formData, "promoCode", 80),
    ctaLink: url(formData, "ctaLink"),
    registrationLink: url(formData, "registrationLink"),
    replayLink: url(formData, "replayLink"),
    notes: optional(formData, "notes", 10000),
    peakAttendance: int(formData, "peakAttendance"),
    avgAttendance: int(formData, "avgAttendance"),
    registrations: int(formData, "registrations"),
    newSubscribers: int(formData, "newSubscribers"),
    leads: int(formData, "leads"),
    orders: int(formData, "orders"),
    revenue: money(formData, "revenue"),
    messages: int(formData, "messages"),
  };
}

/** The issue form → the issue's fields. The type (Issue, Update, Livestream, Promo Launch): one the form leaves out or garbles keeps the current one (or Issue). */
export function issueDataFrom(formData: FormData, options: OptionLists, current: string | null = null, currentType: string | null = null) {
  const status = field(formData, "status", 60);
  return {
    title: field(formData, "title", 200),
    publicationCode: field(formData, "publicationCode", 40),
    mailDate: day(formData, "mailDate"),
    subjectLines: String(formData.get("subjectLines") ?? "")
      .split("\n")
      .map((line) => line.trim().slice(0, 300))
      .filter(Boolean)
      .slice(0, 10),
    status: acceptOption("issue.status", status, options, current, options["issue.status"].includes("Planned") ? "Planned" : (options["issue.status"][0] ?? "Planned")),
    issueType: parseItemType(field(formData, "issueType", 20)) ?? itemTypeOf(currentType),
    writer: optional(formData, "writer", 120),
    body: optional(formData, "body", 100_000),
    notes: optional(formData, "notes", 10_000),
    websiteLink: url(formData, "websiteLink"),
    ctaLink: url(formData, "ctaLink"),
    offer: optional(formData, "offer", 300),
    tickers: parseTickers(field(formData, "tickers", 400)),
  };
}

/** The event form's registry pickers: publication, host gurus (ticked) and the typed guest hosts. */
function eventLinkInput(formData: FormData, guestHosts: string[]) {
  return {
    publicationId: field(formData, "publicationId", 40),
    guruIds: formData.getAll("guruIds").map((v) => String(v).trim()),
    guestHosts,
  };
}

/**
 * The ticked content restrictions (`restrictionIds`), checked against the brand's list: live entries, or removed ones
 * the item already has. null when the form has no restriction field (`restrictionsField`), so the item keeps its own.
 */
async function restrictionsFrom(scope: CalendarScope, formData: FormData, current: string[]): Promise<{ ok: true; ids: string[] | null } | Fail> {
  if (formData.get("restrictionsField") !== "1") return { ok: true, ids: null };
  const sent = formData.getAll("restrictionIds").map((v) => String(v).trim().toLowerCase()).filter(Boolean);
  const list = await loadRestrictions(scope.organizationId, scope.brandId);
  const { ids, unknown } = resolveRestrictions(sent, list, current);
  if (unknown.length) return { ok: false, error: "That content restriction is no longer in the list. Reload the page and pick again." };
  return { ok: true, ids };
}

/** The picked promo project, if it belongs to this brand. "" clears the link. */
async function promoIdFrom(scope: CalendarScope, formData: FormData): Promise<string | null> {
  const project = await projectTitle(scope.organizationId, scope.brandId, field(formData, "promoProjectId", 40));
  return project?.id ?? null;
}

// ── after the response: Brain notes ─────────────────────────────────────────

export function teachEventsLater(scope: CalendarScope, ids: string[]) {
  syncCalendarsSoon(scope.organizationId, scope.actorId);
  // Webinar Rooms whose countdown follows these events get their new start.
  pushEventStartLater(scope.organizationId, ids, scope.actorId);
  after(async () => {
    for (const id of ids.slice(0, 30)) await teachEvent({ organizationId: scope.organizationId, brandId: scope.brandId, eventId: id, actorId: scope.actorId });
  });
}

export function issueSavedLater(scope: CalendarScope, issueId: string) {
  syncCalendarsSoon(scope.organizationId, scope.actorId);
  after(async () => {
    await teachIssue({ organizationId: scope.organizationId, brandId: scope.brandId, issueId, actorId: scope.actorId });
  });
}

// ── events ──────────────────────────────────────────────────────────────────

export async function createEventRecord(scope: CalendarScope, formData: FormData): Promise<{ ok: true; id: string; generated: number } | Fail> {
  const data = eventInputFrom(formData, await loadOptions(scope.organizationId, scope.brandId));
  if (!data.name) return { ok: false, error: "Give the event a name." };
  const errors = validateEventDates(data);
  if (errors.length) return { ok: false, error: errors.join(" ") };
  const repeat = parseRepeat(field(formData, "repeat", 20));
  if (repeat && !data.eventDate) return { ok: false, error: "A repeating event needs an event date." };
  // Publication and host gurus link the brand's own registry records by id; typed hosts naming a guru become links.
  const links = pickEventLinks(eventLinkInput(formData, data.hosts), await loadCalendarRegistry(scope.organizationId, scope.brandId), null);
  const { id, generated, generatedIds } = await createEvent({
    organizationId: scope.organizationId,
    brandId: scope.brandId,
    actorId: scope.actorId,
    data: { ...data, hosts: links.hosts, publicationId: links.publicationId },
    repeat,
    until: day(formData, "repeatUntil"),
  });
  if (links.guruIds.length) await setEventGurus(scope.organizationId, [id, ...generatedIds], links.guruIds);
  const promoProjectId = await promoIdFrom(scope, formData);
  if (promoProjectId) await tenantDb(scope.organizationId).calendarEvent.updateMany({ where: { id }, data: { promoProjectId } });
  await appendOrgAudit(scope.organizationId, {
    actorId: scope.actorId,
    action: "calendar.event.created",
    targetType: "calendar_event",
    targetId: id,
    metadata: { publicationId: links.publicationId, guruIds: links.guruIds, guestHosts: links.hosts.length },
  });
  teachEventsLater(scope, [id]);
  return { ok: true, id, generated };
}

/** Save an edit of a live event of the brand, under the form's scope (single / following). */
export async function updateEventRecord(scope: CalendarScope, before: Row, formData: FormData): Promise<{ ok: true; id: string; touched: number; scope: SeriesScope } | Fail> {
  const seriesScope = normalizeScope(field(formData, "scope", 20));
  const data = eventInputFrom(formData, await loadOptions(scope.organizationId, scope.brandId), before.stage);
  if (!data.name) return { ok: false, error: "Give the event a name." };
  const errors = validateEventDates(data);
  if (errors.length) return { ok: false, error: errors.join(" ") };
  // In single scope the cadence controls are hidden and ignored: one edit never reshapes the series.
  const repeat = parseRepeat(field(formData, "repeat", 20));
  const beforeGurus = (await eventGuruIds(scope.organizationId, [before.id])).get(before.id) ?? [];
  const links = pickEventLinks(eventLinkInput(formData, data.hosts), await loadCalendarRegistry(scope.organizationId, scope.brandId), { publicationId: before.publicationId, guruIds: beforeGurus });
  const { touched, action } = await updateEvent({
    organizationId: scope.organizationId,
    brandId: scope.brandId,
    actorId: scope.actorId,
    before,
    data: { ...data, hosts: links.hosts, publicationId: links.publicationId },
    scope: seriesScope,
    repeat,
    until: day(formData, "repeatUntil"),
  });
  // Host gurus go with the edit: this occurrence, or it and the later ones (new occurrences included).
  await setEventGurus(scope.organizationId, touched, links.guruIds);
  // Leftover host text an editor already kept as typed stays reviewed; new or changed text goes back on Needs linking.
  const reviewed = reviewedAfterSave(before.hosts, links.hosts, before.linksReviewedAt);
  await tenantDb(scope.organizationId).calendarEvent.updateMany({ where: { id: { in: touched } }, data: { linksReviewedAt: reviewed } });
  const linksChanged = before.publicationId !== links.publicationId || beforeGurus.join() !== links.guruIds.join();
  // The promo link belongs to this occurrence only.
  const promoProjectId = await promoIdFrom(scope, formData);
  if (promoProjectId !== before.promoProjectId) await tenantDb(scope.organizationId).calendarEvent.updateMany({ where: { id: before.id }, data: { promoProjectId } });
  await appendOrgAudit(scope.organizationId, {
    actorId: scope.actorId,
    action: "calendar.event.updated",
    targetType: "calendar_event",
    targetId: before.id,
    metadata: {
      scope: seriesScope,
      seriesAction: action,
      touched: touched.length,
      ...(linksChanged ? { publicationId: links.publicationId, guruIds: links.guruIds } : {}),
    },
  });
  teachEventsLater(scope, touched);
  return { ok: true, id: before.id, touched: touched.length, scope: seriesScope };
}

/** Move one occurrence (or it and every later one) to the trash. Returns how many went. */
export async function deleteEventRecord(scope: CalendarScope, event: Row, scopeValue: string): Promise<number> {
  const seriesScope = normalizeScope(scopeValue);
  const count = await deleteEvent({ organizationId: scope.organizationId, event, scope: seriesScope });
  await appendOrgAudit(scope.organizationId, { actorId: scope.actorId, action: "calendar.event.deleted", targetType: "calendar_event", targetId: event.id, metadata: { scope: seriesScope, count } });
  syncCalendarsSoon(scope.organizationId, scope.actorId);
  return count;
}

// ── issues ──────────────────────────────────────────────────────────────────

/** The brand's Publication Setup record with this code (an issue's publication), or null. */
async function publicationRecord(scope: CalendarScope, code: string): Promise<{ id: string } | null> {
  if (!code) return null;
  return tenantDb(scope.organizationId).calendarPublication.findFirst({ where: { brandId: scope.brandId, code }, select: { id: true } });
}

const NO_PUBLICATION = "Pick a publication. Add publications in Publication Setup.";

/**
 * The issue's guru and list, from the brand's own registry records: the guru picker (or a typed writer naming one
 * guru), and a list of the issue's registry publication (its Publication Setup record's publication).
 */
async function issueLinksFrom(scope: CalendarScope, formData: FormData, writer: string | null, setupRecordId: string, current: IssueRow | null) {
  const registry = await loadCalendarRegistry(scope.organizationId, scope.brandId);
  const registryPublicationId = registryPublicationOf(registry, setupRecordId)?.id ?? null;
  const currentRecord = current ? await publicationRecord(scope, current.publicationCode) : null;
  const currentPublicationId = registryPublicationOf(registry, currentRecord?.id)?.id ?? null;
  // The publication changed and the list sent is still the old one (a save without a script, an AI update that only
  // changed the publication): the old publication's list is cleared. A list picked for the new publication is kept.
  const sentList = field(formData, "listId", 40).toLowerCase();
  const publicationChanged = Boolean(current && currentRecord?.id !== setupRecordId);
  const listId = publicationChanged && current?.listId && sentList === current.listId ? "" : sentList;
  const links = pickIssueLinks(
    { guruId: field(formData, "guruId", 40), listId, writer },
    registry,
    registryPublicationId,
    current ? { guruId: current.guruId, listId: current.listId, registryPublicationId: currentPublicationId } : null,
  );
  // A list is only one of the issue's publication: say so rather than dropping the pick.
  if (listId && !links.listId) return { ok: false as const, error: "That list is not a list of the issue's publication. Pick one of its lists, or No list." };
  return { ok: true as const, links };
}

export async function createIssueRecord(scope: CalendarScope, formData: FormData): Promise<{ ok: true; id: string } | Fail> {
  const data = { ...issueDataFrom(formData, await loadOptions(scope.organizationId, scope.brandId)), promoProjectId: await promoIdFrom(scope, formData) };
  // An item made for a promo project with no type picked is that promo's launch send.
  if (!parseItemType(field(formData, "issueType", 20)) && data.promoProjectId) data.issueType = "promo_launch";
  if (!data.title) return { ok: false, error: "Give the issue a title." };
  const record = await publicationRecord(scope, data.publicationCode);
  if (!record) return { ok: false, error: NO_PUBLICATION };
  const picked = await issueLinksFrom(scope, formData, data.writer, record.id, null);
  if (!picked.ok) return picked;
  const links = picked.links;
  const restrictions = await restrictionsFrom(scope, formData, []);
  if (!restrictions.ok) return restrictions;
  // The item and its content restrictions save together.
  const issue = await withOrgContext(rawPrisma(), scope.organizationId, async (tx) => {
    const made = await tx.calendarIssue.create({
      data: {
        organizationId: scope.organizationId,
        brandId: scope.brandId,
        ...data,
        ...links,
        mailDate: data.mailDate ? new Date(`${data.mailDate}T00:00:00Z`) : null,
        createdById: scope.actorId,
        updatedById: scope.actorId,
      },
      select: { id: true },
    });
    if (restrictions.ids?.length) await writeIssueRestrictions(tx, scope.organizationId, made.id, restrictions.ids);
    return made;
  });
  await appendOrgAudit(scope.organizationId, {
    actorId: scope.actorId,
    action: "calendar.issue.created",
    targetType: "calendar_issue",
    targetId: issue.id,
    metadata: { guruId: links.guruId, listId: links.listId, type: data.issueType, ...(restrictions.ids?.length ? { restrictionIds: restrictions.ids } : {}) },
  });
  issueSavedLater(scope, issue.id);
  return { ok: true, id: issue.id };
}

export async function updateIssueRecord(scope: CalendarScope, issue: IssueRow, formData: FormData): Promise<{ ok: true; id: string } | Fail> {
  const data = { ...issueDataFrom(formData, await loadOptions(scope.organizationId, scope.brandId), issue.status, issue.issueType), promoProjectId: await promoIdFrom(scope, formData) };
  if (!data.title) return { ok: false, error: "Give the issue a title." };
  const record = await publicationRecord(scope, data.publicationCode);
  if (!record) return { ok: false, error: NO_PUBLICATION };
  const picked = await issueLinksFrom(scope, formData, data.writer, record.id, issue);
  if (!picked.ok) return picked;
  const links = picked.links;
  const restrictions = await restrictionsFrom(scope, formData, (await issueRestrictionIds(scope.organizationId, [issue.id])).get(issue.id) ?? []);
  if (!restrictions.ok) return restrictions;
  // Leftover writer text an editor already kept as typed stays reviewed; new or changed text goes back on Needs linking.
  const linksReviewedAt = reviewedAfterSave([issue.writer], [links.writer], issue.linksReviewedAt);
  const restricted = await withOrgContext(rawPrisma(), scope.organizationId, async (tx) => {
    await tx.calendarIssue.updateMany({
      where: { id: issue.id, organizationId: scope.organizationId },
      data: { ...data, ...links, linksReviewedAt, mailDate: data.mailDate ? new Date(`${data.mailDate}T00:00:00Z`) : null, updatedById: scope.actorId },
    });
    return restrictions.ids ? writeIssueRestrictions(tx, scope.organizationId, issue.id, restrictions.ids) : null;
  });
  const linksChanged = issue.guruId !== links.guruId || issue.listId !== links.listId;
  const typeChanged = issue.issueType !== data.issueType;
  const metadata = {
    ...(linksChanged ? { guruId: links.guruId, listId: links.listId } : {}),
    ...(typeChanged ? { type: data.issueType, previousType: issue.issueType } : {}),
    ...(restricted?.changed ? { restrictionsAdded: restricted.added, restrictionsRemoved: restricted.removed } : {}),
  };
  await appendOrgAudit(scope.organizationId, {
    actorId: scope.actorId,
    action: "calendar.issue.updated",
    targetType: "calendar_issue",
    targetId: issue.id,
    ...(Object.keys(metadata).length ? { metadata } : {}),
  });
  issueSavedLater(scope, issue.id);
  return { ok: true, id: issue.id };
}

export async function deleteIssueRecord(scope: CalendarScope, issue: IssueRow): Promise<void> {
  // updatedById: who removed it (a schedule-linked item's removal records a skip by that person).
  await tenantDb(scope.organizationId).calendarIssue.updateMany({ where: { id: issue.id }, data: { deletedAt: new Date(), updatedById: scope.actorId } });
  await appendOrgAudit(scope.organizationId, { actorId: scope.actorId, action: "calendar.issue.deleted", targetType: "calendar_issue", targetId: issue.id });
  // Schedule feed: the removal skipped its slot, so it is not created again.
  if (issue.schedulePublicationId) await syncScheduleFeedSafely(scope.organizationId, { publicationIds: [issue.schedulePublicationId], actorId: scope.actorId, reason: "item" });
  syncCalendarsSoon(scope.organizationId, scope.actorId);
}


// ── trash ───────────────────────────────────────────────────────────────────

/** Restore one trashed event, issue or series of the brand. */
export async function restoreRecord(scope: CalendarScope, kind: TrashKind, id: string): Promise<{ ok: true; events: string[]; issues: string[] } | Fail> {
  const result = await restoreFromTrash(scope.organizationId, scope.brandId, kind, id, scope.actorId);
  if ("error" in result) return { ok: false, error: result.error };
  await appendOrgAudit(scope.organizationId, { actorId: scope.actorId, action: `calendar.${kind}.restored`, targetType: `calendar_${kind}`, targetId: id, metadata: { events: result.events.length } });
  syncCalendarsSoon(scope.organizationId, scope.actorId);
  pushEventStartLater(scope.organizationId, result.events, scope.actorId);
  after(async () => {
    for (const eventId of result.events.slice(0, 30)) await teachEvent({ organizationId: scope.organizationId, brandId: scope.brandId, eventId, actorId: scope.actorId });
    for (const issueId of result.issues) await teachIssue({ organizationId: scope.organizationId, brandId: scope.brandId, issueId, actorId: scope.actorId });
  });
  return { ok: true, ...result };
}
