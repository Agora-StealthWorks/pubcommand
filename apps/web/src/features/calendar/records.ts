import { appendOrgAudit, tenantDb } from "@pubcommand/db";
import { after } from "next/server";
import { isDay } from "../../../../../modules/editorial/dates";
import { acceptOption, type OptionLists } from "../../../../../modules/editorial/options";
import { normalizeScope, type SeriesScope } from "../../../../../modules/editorial/recurrence";
import { validateEventDates } from "../../../../../modules/editorial/stages";
import { parseTickers } from "../../../../../modules/editorial/tickers";
import { type TrashKind } from "../../../../../modules/editorial/trash";
import { AIRTABLE_SYNC_ENABLED } from "../../../../../modules/editorial/features";
import { pushRecord } from "./airtable-sync";
import { field, int, list, money, optional, time, url } from "./context";
import { createEvent, deleteEvent, parseRepeat, updateEvent, type EventInput } from "./events";
import { loadOptions } from "./options";
import { projectTitle } from "../promo-projects/data";
import { teachEvent, teachIssue } from "./teach";
import { restoreFromTrash } from "./trash";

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

/** The picked promo project, if it belongs to this brand. "" clears the link. */
async function promoIdFrom(scope: CalendarScope, formData: FormData): Promise<string | null> {
  const project = await projectTitle(scope.organizationId, scope.brandId, field(formData, "promoProjectId", 40));
  return project?.id ?? null;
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

// ── events ──────────────────────────────────────────────────────────────────

export async function createEventRecord(scope: CalendarScope, formData: FormData): Promise<{ ok: true; id: string; generated: number } | Fail> {
  const data = eventInputFrom(formData, await loadOptions(scope.organizationId, scope.brandId));
  if (!data.name) return { ok: false, error: "Give the event a name." };
  const errors = validateEventDates(data);
  if (errors.length) return { ok: false, error: errors.join(" ") };
  const repeat = parseRepeat(field(formData, "repeat", 20));
  if (repeat && !data.eventDate) return { ok: false, error: "A repeating event needs an event date." };
  const { id, generated } = await createEvent({ organizationId: scope.organizationId, brandId: scope.brandId, actorId: scope.actorId, data, repeat, until: day(formData, "repeatUntil") });
  const promoProjectId = await promoIdFrom(scope, formData);
  if (promoProjectId) await tenantDb(scope.organizationId).calendarEvent.updateMany({ where: { id }, data: { promoProjectId } });
  await appendOrgAudit(scope.organizationId, { actorId: scope.actorId, action: "calendar.event.created", targetType: "calendar_event", targetId: id });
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
  const { touched, action } = await updateEvent({
    organizationId: scope.organizationId,
    brandId: scope.brandId,
    actorId: scope.actorId,
    before,
    data,
    scope: seriesScope,
    repeat,
    until: day(formData, "repeatUntil"),
  });
  // The promo link belongs to this occurrence only.
  const promoProjectId = await promoIdFrom(scope, formData);
  if (promoProjectId !== before.promoProjectId) await tenantDb(scope.organizationId).calendarEvent.updateMany({ where: { id: before.id }, data: { promoProjectId } });
  await appendOrgAudit(scope.organizationId, {
    actorId: scope.actorId,
    action: "calendar.event.updated",
    targetType: "calendar_event",
    targetId: before.id,
    metadata: { scope: seriesScope, seriesAction: action, touched: touched.length },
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

async function publicationExists(scope: CalendarScope, code: string): Promise<boolean> {
  return Boolean(code && (await tenantDb(scope.organizationId).calendarPublication.findFirst({ where: { brandId: scope.brandId, code }, select: { id: true } })));
}

const NO_PUBLICATION = "Pick a publication. Add publications under Setup.";

export async function createIssueRecord(scope: CalendarScope, formData: FormData): Promise<{ ok: true; id: string } | Fail> {
  const data = { ...issueDataFrom(formData, await loadOptions(scope.organizationId, scope.brandId)), promoProjectId: await promoIdFrom(scope, formData) };
  if (!data.title) return { ok: false, error: "Give the issue a title." };
  if (!(await publicationExists(scope, data.publicationCode))) return { ok: false, error: NO_PUBLICATION };
  const issue = await tenantDb(scope.organizationId).calendarIssue.create({
    data: {
      organizationId: scope.organizationId,
      brandId: scope.brandId,
      ...data,
      mailDate: data.mailDate ? new Date(`${data.mailDate}T00:00:00Z`) : null,
      createdById: scope.actorId,
      updatedById: scope.actorId,
    },
    select: { id: true },
  });
  await appendOrgAudit(scope.organizationId, { actorId: scope.actorId, action: "calendar.issue.created", targetType: "calendar_issue", targetId: issue.id });
  issueSavedLater(scope, issue.id);
  return { ok: true, id: issue.id };
}

export async function updateIssueRecord(scope: CalendarScope, issue: IssueRow, formData: FormData): Promise<{ ok: true; id: string } | Fail> {
  const data = { ...issueDataFrom(formData, await loadOptions(scope.organizationId, scope.brandId), issue.status), promoProjectId: await promoIdFrom(scope, formData) };
  if (!data.title) return { ok: false, error: "Give the issue a title." };
  if (!(await publicationExists(scope, data.publicationCode))) return { ok: false, error: NO_PUBLICATION };
  await tenantDb(scope.organizationId).calendarIssue.updateMany({
    where: { id: issue.id },
    data: { ...data, mailDate: data.mailDate ? new Date(`${data.mailDate}T00:00:00Z`) : null, updatedById: scope.actorId },
  });
  await appendOrgAudit(scope.organizationId, { actorId: scope.actorId, action: "calendar.issue.updated", targetType: "calendar_issue", targetId: issue.id });
  issueSavedLater(scope, issue.id);
  return { ok: true, id: issue.id };
}

export async function deleteIssueRecord(scope: CalendarScope, issue: IssueRow): Promise<void> {
  await tenantDb(scope.organizationId).calendarIssue.updateMany({ where: { id: issue.id }, data: { deletedAt: new Date() } });
  await appendOrgAudit(scope.organizationId, { actorId: scope.actorId, action: "calendar.issue.deleted", targetType: "calendar_issue", targetId: issue.id });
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
