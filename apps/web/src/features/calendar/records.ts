import { appendOrgAudit, rawPrisma, tenantDb, withOrgContext } from "@pubcommand/db";
import { after } from "next/server";
import { fromDay, isDay } from "../../../../../modules/editorial/dates";
import { acceptOption, type OptionLists } from "../../../../../modules/editorial/options";
import { nameList, pickPromoLinks, promoChanges, type PromoSnapshot } from "../../../../../modules/editorial/promos";
import { normalizeScope, type SeriesScope } from "../../../../../modules/editorial/recurrence";
import { validateEventDates } from "../../../../../modules/editorial/stages";
import { parseTickers } from "../../../../../modules/editorial/tickers";
import { type TrashKind } from "../../../../../modules/editorial/trash";
import { AIRTABLE_SYNC_ENABLED } from "../../../../../modules/editorial/features";
import { pushRecord } from "./airtable-sync";
import { field, int, list, money, optional, time, url } from "./context";
import { createEvent, deleteEvent, parseRepeat, updateEvent, type EventInput } from "./events";
import { loadOptions } from "./options";
import { findPromo, getPromoPickerOptions, logPromoActivity, setPromoEditors, syncLaunchEvent, teachPromo, type LoadedPromo } from "./promos";
import { teachEvent, teachIssue } from "./teach";
import { restoreFromTrash } from "./trash";
import { eventGuruIds, loadCalendarRegistry, setEventGurus } from "./registry-links";
import { pickEventLinks, pickIssueLinks, registryPublicationOf, reviewedAfterSave } from "./registry-links-core";

/**
 * The calendar's saves, shared by its server actions (features/calendar/actions.ts, promo-actions.ts,
 * settings-actions.ts) and the AI agents' calendar tools (features/agents/calendar-tools.ts). Each takes
 * the brand it works in and the form fields, checks them the same way, writes, logs to the audit log and
 * teaches the Brain after the response. The caller has already checked editorial.write in that brand and
 * that the record it passes belongs to it.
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

export function issueDataFrom(formData: FormData, options: OptionLists, current: string | null = null) {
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
    issueType: optional(formData, "issueType", 80),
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

/** The picked calendar promo, if it belongs to this brand. "" clears the link. */
async function promoIdFrom(scope: CalendarScope, formData: FormData): Promise<string | null> {
  const promo = await findPromo(scope.organizationId, scope.brandId, field(formData, "calendarPromoId", 40));
  return promo?.id ?? null;
}

async function promoInputFrom(scope: CalendarScope, formData: FormData, options: OptionLists, current: LoadedPromo | null) {
  // Publication and editors link to Publication Setup records by id; names are read from them.
  const picks = await getPromoPickerOptions(scope.organizationId, scope.brandId);
  const links = pickPromoLinks(
    {
      publication: field(formData, "calendarPublicationId", 40),
      editorIds: formData.getAll("editorIds").map((v) => String(v).trim()),
      keepLegacyGurus: formData.getAll("legacyGurus").map((v) => String(v).trim()),
    },
    picks,
    current,
  );
  return {
    name: field(formData, "name", 200),
    promoType: optional(formData, "promoType", 60),
    stage: acceptOption("promo.stage", field(formData, "stage", 60), options, current?.stage ?? null, options["promo.stage"][0] ?? "Idea"),
    format: optional(formData, "format", 80),
    calendarPublicationId: links.calendarPublicationId,
    product: links.product,
    // Only names that matched no editor stay as text; linked editors are saved as links.
    gurus: links.legacyGurus,
    editorIds: links.editorIds,
    shownGurus: [...links.editorNames, ...links.legacyGurus],
    writers: nameList(field(formData, "writers", 600)),
    notes: optional(formData, "notes", 10_000),
    targetedDate: day(formData, "targetedDate"),
    launchDate: day(formData, "launchDate"),
    launchEstimated: formData.get("launchEstimated") === "1",
    copyPlatformUrl: url(formData, "copyPlatformUrl"),
    hotlistPageUrl: url(formData, "hotlistPageUrl"),
    promoFileUrl: url(formData, "promoFileUrl"),
  };
}

type PromoInput = Awaited<ReturnType<typeof promoInputFrom>>;

/** The calendar_promos columns of a form input (editor links are saved separately). */
function promoRow(data: PromoInput) {
  const { editorIds: _editorIds, shownGurus: _shown, ...row } = data;
  return { ...row, targetedDate: fromDay(data.targetedDate), launchDate: fromDay(data.launchDate) };
}

/** What a person sees: the publication code and editor names read through the links. */
function snapshot(p: PromoInput | LoadedPromo): PromoSnapshot {
  const gurus = "shownGurus" in p ? p.shownGurus : p.gurus;
  return { name: p.name, stage: p.stage, promoType: p.promoType, format: p.format, product: p.product, writers: p.writers, gurus, launchDate: p.launchDate, launchEstimated: p.launchEstimated, targetedDate: p.targetedDate };
}

// ── after the response: Brain notes and the Airtable write-back ─────────────

export function teachEventsLater(scope: CalendarScope, ids: string[]) {
  after(async () => {
    for (const id of ids.slice(0, 30)) await teachEvent({ organizationId: scope.organizationId, brandId: scope.brandId, eventId: id, actorId: scope.actorId });
    // Airtable write-back (soft-fail, logged); the sync job retries anything left over. Off for now.
    if (AIRTABLE_SYNC_ENABLED) for (const id of ids.slice(0, 100)) await pushRecord({ organizationId: scope.organizationId, brandId: scope.brandId, entity: "event", id });
  });
}

export function issueSavedLater(scope: CalendarScope, issueId: string) {
  after(async () => {
    await teachIssue({ organizationId: scope.organizationId, brandId: scope.brandId, issueId, actorId: scope.actorId });
    if (AIRTABLE_SYNC_ENABLED) await pushRecord({ organizationId: scope.organizationId, brandId: scope.brandId, entity: "issue", id: issueId });
  });
}

function promoSavedLater(scope: CalendarScope, promoId: string) {
  after(() => teachPromo({ organizationId: scope.organizationId, promoId, actorId: scope.actorId }));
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
  const calendarPromoId = await promoIdFrom(scope, formData);
  if (calendarPromoId) await tenantDb(scope.organizationId).calendarEvent.updateMany({ where: { id }, data: { calendarPromoId } });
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
  const calendarPromoId = await promoIdFrom(scope, formData);
  if (calendarPromoId !== before.calendarPromoId) await tenantDb(scope.organizationId).calendarEvent.updateMany({ where: { id: before.id }, data: { calendarPromoId } });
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
  return count;
}

// ── issues ──────────────────────────────────────────────────────────────────

/** The brand's Publication Setup record with this code (an issue's publication), or null. */
async function publicationRecord(scope: CalendarScope, code: string): Promise<{ id: string } | null> {
  if (!code) return null;
  return tenantDb(scope.organizationId).calendarPublication.findFirst({ where: { brandId: scope.brandId, code }, select: { id: true } });
}

const NO_PUBLICATION = "Pick a publication. Add publications under Setup.";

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
  const data = { ...issueDataFrom(formData, await loadOptions(scope.organizationId, scope.brandId)), calendarPromoId: await promoIdFrom(scope, formData) };
  if (!data.title) return { ok: false, error: "Give the issue a title." };
  const record = await publicationRecord(scope, data.publicationCode);
  if (!record) return { ok: false, error: NO_PUBLICATION };
  const picked = await issueLinksFrom(scope, formData, data.writer, record.id, null);
  if (!picked.ok) return picked;
  const links = picked.links;
  const issue = await tenantDb(scope.organizationId).calendarIssue.create({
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
  await appendOrgAudit(scope.organizationId, {
    actorId: scope.actorId,
    action: "calendar.issue.created",
    targetType: "calendar_issue",
    targetId: issue.id,
    metadata: { guruId: links.guruId, listId: links.listId },
  });
  issueSavedLater(scope, issue.id);
  return { ok: true, id: issue.id };
}

export async function updateIssueRecord(scope: CalendarScope, issue: IssueRow, formData: FormData): Promise<{ ok: true; id: string } | Fail> {
  const data = { ...issueDataFrom(formData, await loadOptions(scope.organizationId, scope.brandId), issue.status), calendarPromoId: await promoIdFrom(scope, formData) };
  if (!data.title) return { ok: false, error: "Give the issue a title." };
  const record = await publicationRecord(scope, data.publicationCode);
  if (!record) return { ok: false, error: NO_PUBLICATION };
  const picked = await issueLinksFrom(scope, formData, data.writer, record.id, issue);
  if (!picked.ok) return picked;
  const links = picked.links;
  // Leftover writer text an editor already kept as typed stays reviewed; new or changed text goes back on Needs linking.
  const linksReviewedAt = reviewedAfterSave([issue.writer], [links.writer], issue.linksReviewedAt);
  await tenantDb(scope.organizationId).calendarIssue.updateMany({
    where: { id: issue.id },
    data: { ...data, ...links, linksReviewedAt, mailDate: data.mailDate ? new Date(`${data.mailDate}T00:00:00Z`) : null, updatedById: scope.actorId },
  });
  const linksChanged = issue.guruId !== links.guruId || issue.listId !== links.listId;
  await appendOrgAudit(scope.organizationId, {
    actorId: scope.actorId,
    action: "calendar.issue.updated",
    targetType: "calendar_issue",
    targetId: issue.id,
    ...(linksChanged ? { metadata: { guruId: links.guruId, listId: links.listId } } : {}),
  });
  issueSavedLater(scope, issue.id);
  return { ok: true, id: issue.id };
}

export async function deleteIssueRecord(scope: CalendarScope, issue: IssueRow): Promise<void> {
  await tenantDb(scope.organizationId).calendarIssue.updateMany({ where: { id: issue.id }, data: { deletedAt: new Date() } });
  await appendOrgAudit(scope.organizationId, { actorId: scope.actorId, action: "calendar.issue.deleted", targetType: "calendar_issue", targetId: issue.id });
}

// ── promos ──────────────────────────────────────────────────────────────────

export async function createPromoRecord(scope: CalendarScope, formData: FormData): Promise<{ ok: true; id: string; launchEvent: boolean } | Fail> {
  const options = await loadOptions(scope.organizationId, scope.brandId);
  const data = await promoInputFrom(scope, formData, options, null);
  if (!data.name) return { ok: false, error: "Give the promo a name." };
  const promo = await withOrgContext(rawPrisma(), scope.organizationId, async (tx) => {
    const made = await tx.calendarPromo.create({
      data: { organizationId: scope.organizationId, brandId: scope.brandId, ...promoRow(data), createdById: scope.actorId, updatedById: scope.actorId },
      select: { id: true },
    });
    await setPromoEditors(scope.organizationId, made.id, data.editorIds, tx);
    return made;
  });
  await logPromoActivity(scope.organizationId, promo.id, scope.actorId, [{ kind: "created", toValue: data.stage }]);
  await appendOrgAudit(scope.organizationId, {
    actorId: scope.actorId,
    action: "calendar.promo.created",
    targetType: "calendar_promo",
    targetId: promo.id,
    metadata: { calendarPublicationId: data.calendarPublicationId, editorIds: data.editorIds },
  });
  const launch = await syncLaunchEvent({ organizationId: scope.organizationId, brandId: scope.brandId, promoId: promo.id, actorId: scope.actorId, defaultEventStage: options["event.stage"][0] ?? "Idea" });
  promoSavedLater(scope, promo.id);
  return { ok: true, id: promo.id, launchEvent: Boolean(launch) };
}

export async function updatePromoRecord(scope: CalendarScope, before: LoadedPromo, formData: FormData): Promise<{ ok: true; id: string; launchEvent: boolean; changed: string[] } | Fail> {
  const options = await loadOptions(scope.organizationId, scope.brandId);
  const data = await promoInputFrom(scope, formData, options, before);
  if (!data.name) return { ok: false, error: "Give the promo a name." };
  await withOrgContext(rawPrisma(), scope.organizationId, async (tx) => {
    await tx.calendarPromo.updateMany({ where: { id: before.id }, data: { ...promoRow(data), updatedById: scope.actorId } });
    await setPromoEditors(scope.organizationId, before.id, data.editorIds, tx);
  });
  const changes = promoChanges(snapshot(before), snapshot(data));
  await logPromoActivity(scope.organizationId, before.id, scope.actorId, changes);
  await appendOrgAudit(scope.organizationId, {
    actorId: scope.actorId,
    action: "calendar.promo.updated",
    targetType: "calendar_promo",
    targetId: before.id,
    metadata: { changed: changes.map((c) => c.field), calendarPublicationId: data.calendarPublicationId, editorIds: data.editorIds },
  });
  const launch = await syncLaunchEvent({ organizationId: scope.organizationId, brandId: scope.brandId, promoId: before.id, actorId: scope.actorId, defaultEventStage: options["event.stage"][0] ?? "Idea" });
  promoSavedLater(scope, before.id);
  return { ok: true, id: before.id, launchEvent: Boolean(launch), changed: changes.map((c) => c.field) };
}

/** Move a promo to another stage (the board's quick control). */
export async function movePromoStageRecord(scope: CalendarScope, before: LoadedPromo, wanted: string): Promise<{ ok: true; changed: boolean } | Fail> {
  const options = await loadOptions(scope.organizationId, scope.brandId);
  if (!options["promo.stage"].includes(wanted) && wanted !== before.stage) return { ok: false, error: "Pick a stage from the list." };
  if (wanted === before.stage) return { ok: true, changed: false };
  await tenantDb(scope.organizationId).calendarPromo.updateMany({ where: { id: before.id }, data: { stage: wanted, updatedById: scope.actorId } });
  await logPromoActivity(scope.organizationId, before.id, scope.actorId, [{ kind: "stage", field: "Stage", fromValue: before.stage, toValue: wanted }]);
  await appendOrgAudit(scope.organizationId, { actorId: scope.actorId, action: "calendar.promo.stage", targetType: "calendar_promo", targetId: before.id, metadata: { from: before.stage, to: wanted } });
  await syncLaunchEvent({ organizationId: scope.organizationId, brandId: scope.brandId, promoId: before.id, actorId: scope.actorId, defaultEventStage: options["event.stage"][0] ?? "Idea" });
  promoSavedLater(scope, before.id);
  return { ok: true, changed: true };
}

export async function deletePromoRecord(scope: CalendarScope, promo: LoadedPromo): Promise<void> {
  await tenantDb(scope.organizationId).calendarPromo.updateMany({ where: { id: promo.id }, data: { deletedAt: new Date(), updatedById: scope.actorId } });
  await appendOrgAudit(scope.organizationId, { actorId: scope.actorId, action: "calendar.promo.deleted", targetType: "calendar_promo", targetId: promo.id });
}

// ── trash ───────────────────────────────────────────────────────────────────

/** Restore one trashed event, issue or series of the brand. */
export async function restoreRecord(scope: CalendarScope, kind: TrashKind, id: string): Promise<{ ok: true; events: string[]; issues: string[] } | Fail> {
  const result = await restoreFromTrash(scope.organizationId, scope.brandId, kind, id);
  if ("error" in result) return { ok: false, error: result.error };
  await appendOrgAudit(scope.organizationId, { actorId: scope.actorId, action: `calendar.${kind}.restored`, targetType: `calendar_${kind}`, targetId: id, metadata: { events: result.events.length } });
  after(async () => {
    for (const eventId of result.events.slice(0, 30)) await teachEvent({ organizationId: scope.organizationId, brandId: scope.brandId, eventId, actorId: scope.actorId });
    for (const issueId of result.issues) await teachIssue({ organizationId: scope.organizationId, brandId: scope.brandId, issueId, actorId: scope.actorId });
  });
  return { ok: true, ...result };
}
