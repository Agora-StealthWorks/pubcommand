"use server";

import { assertAgentMay } from "@/lib/auth";
import { runText } from "@pubcommand/ai";
import { brandProfile, brandPromptContext } from "@pubcommand/core";
import { appendOrgAudit, tenantDb } from "@pubcommand/db";
import { after } from "next/server";
import { redirect } from "next/navigation";
import { writingAssist } from "../../../../../modules/editorial/assist";
import { isDay } from "../../../../../modules/editorial/dates";
import { normalizeScope } from "../../../../../modules/editorial/recurrence";
import { missingRequired, parseCsv } from "../../../../../modules/editorial/stats";
import { isHexColor } from "../../../../../modules/editorial/stages";
import { SEND_STATS_ENABLED, WHATS_WORKING_ENABLED } from "../../../../../modules/editorial/features";
import { loadOptions } from "./options";
import { calendarAction, field, UUID, withMessage, type CalendarCtx } from "./context";
import { createEvent } from "./events";
import { logAiUsage } from "../ai/usage";
import {
  createEventRecord,
  createIssueRecord,
  deleteEventRecord,
  deleteIssueRecord,
  eventInputFrom,
  issueSavedLater,
  teachEventsLater,
  updateEventRecord,
  updateIssueRecord,
  type CalendarScope,
} from "./records";
import { importStats, mappingFromForm } from "./stats";
import { teachIssue } from "./teach";
import { runWhatsWorking, WINDOW_DAYS } from "./whats-working";

function day(formData: FormData, key: string): string | null {
  const value = field(formData, key, 10);
  return isDay(value) ? value : null;
}

function scopeOf(ctx: CalendarCtx): CalendarScope {
  return { organizationId: ctx.resolved.id, brandId: ctx.brand.id, actorId: ctx.actorId };
}

export async function createEventAction(formData: FormData) {
  const ctx = await calendarAction("editorial.write", "/editorial/events/new");
  const result = await createEventRecord(scopeOf(ctx), formData);
  if (!result.ok) redirect(withMessage("/editorial/events/new", "error", result.error));
  redirect(withMessage(`/editorial/events/${result.id}`, "notice", result.generated ? `Event saved with ${result.generated} more occurrences.` : "Event saved."));
}

export async function quickAddAction(formData: FormData) {
  const ctx = await calendarAction("editorial.write");
  const kind = field(formData, "kind", 10);
  const title = field(formData, "title", 200);
  const date = day(formData, "date");
  if (!title) redirect(withMessage("/editorial", "error", "Type a name first."));
  const db = tenantDb(ctx.resolved.id);
  if (kind === "issue") {
    const code = field(formData, "publicationCode", 40);
    const pub = await db.calendarPublication.findFirst({ where: { brandId: ctx.brand.id, code } });
    if (!pub) redirect(withMessage("/editorial", "error", "Pick a publication for the issue (add one under Setup)."));
    const issue = await db.calendarIssue.create({
      data: { organizationId: ctx.resolved.id, brandId: ctx.brand.id, title, publicationCode: pub.code, mailDate: date ? new Date(`${date}T00:00:00Z`) : null, createdById: ctx.actorId, updatedById: ctx.actorId },
      select: { id: true },
    });
    await appendOrgAudit(ctx.resolved.id, { actorId: ctx.actorId, action: "calendar.issue.created", targetType: "calendar_issue", targetId: issue.id });
    issueSavedLater(scopeOf(ctx), issue.id);
    redirect(withMessage(`/editorial/issues/${issue.id}`, "notice", "Issue added. Fill in the rest when you are ready."));
  }
  const { id } = await createEvent({
    organizationId: ctx.resolved.id,
    brandId: ctx.brand.id,
    actorId: ctx.actorId,
    data: { ...eventInputFrom(new FormData(), null), name: title, eventDate: date, stage: (await loadOptions(ctx.resolved.id, ctx.brand.id))["event.stage"][0] ?? "Idea" },
    repeat: null,
    until: null,
  });
  await appendOrgAudit(ctx.resolved.id, { actorId: ctx.actorId, action: "calendar.event.created", targetType: "calendar_event", targetId: id });
  teachEventsLater(scopeOf(ctx), [id]);
  redirect(withMessage(`/editorial/events/${id}`, "notice", "Event added. Fill in the rest when you are ready."));
}

async function ownEvent(ctx: CalendarCtx, id: string) {
  const event = UUID.test(id) ? await tenantDb(ctx.resolved.id).calendarEvent.findFirst({ where: { id, brandId: ctx.brand.id, deletedAt: null } }) : null;
  if (!event) redirect(withMessage("/editorial", "error", "That event no longer exists."));
  return event;
}

export async function updateEventAction(formData: FormData) {
  const ctx = await calendarAction("editorial.write");
  const before = await ownEvent(ctx, field(formData, "eventId", 40));
  const scope = normalizeScope(field(formData, "scope", 20));
  const result = await updateEventRecord(scopeOf(ctx), before, formData);
  if (!result.ok) redirect(withMessage(`/editorial/events/${before.id}/edit?scope=${scope}`, "error", result.error));
  const message = result.touched > 1 ? `Saved this and ${result.touched - 1} later occurrences.` : "Saved.";
  redirect(withMessage(`/editorial/events/${before.id}`, "notice", message));
}

export async function deleteEventAction(formData: FormData) {
  await assertAgentMay("delete", "editorial");
  const ctx = await calendarAction("editorial.write");
  const event = await ownEvent(ctx, field(formData, "eventId", 40));
  const count = await deleteEventRecord(scopeOf(ctx), event, field(formData, "scope", 20));
  redirect(withMessage("/editorial", "notice", `${count > 1 ? `${count} occurrences` : "Event"} moved to the trash. Restore from Setup → Trash.`));
}

export async function createIssueAction(formData: FormData) {
  const ctx = await calendarAction("editorial.write", "/editorial/issues/new");
  const result = await createIssueRecord(scopeOf(ctx), formData);
  if (!result.ok) redirect(withMessage("/editorial/issues/new", "error", result.error));
  redirect(withMessage(`/editorial/issues/${result.id}`, "notice", "Issue saved."));
}

async function ownIssue(ctx: CalendarCtx, id: string) {
  const issue = UUID.test(id) ? await tenantDb(ctx.resolved.id).calendarIssue.findFirst({ where: { id, brandId: ctx.brand.id, deletedAt: null } }) : null;
  if (!issue) redirect(withMessage("/editorial", "error", "That issue no longer exists."));
  return issue;
}

export async function updateIssueAction(formData: FormData) {
  const ctx = await calendarAction("editorial.write");
  const issue = await ownIssue(ctx, field(formData, "issueId", 40));
  const result = await updateIssueRecord(scopeOf(ctx), issue, formData);
  if (!result.ok) redirect(withMessage(`/editorial/issues/${issue.id}/edit`, "error", result.error));
  redirect(withMessage(`/editorial/issues/${issue.id}`, "notice", "Saved."));
}

export async function deleteIssueAction(formData: FormData) {
  await assertAgentMay("delete", "editorial");
  const ctx = await calendarAction("editorial.write");
  const issue = await ownIssue(ctx, field(formData, "issueId", 40));
  await deleteIssueRecord(scopeOf(ctx), issue);
  redirect(withMessage("/editorial", "notice", "Issue moved to the trash. Restore it from Setup → Trash."));
}

// Publications are owned by Publication Setup now (features/pubsetup/actions.ts):
// the calendar no longer creates, edits or deletes them.

export async function saveChannelAction(formData: FormData) {
  const ctx = await calendarAction("editorial.write", "/editorial/setup");
  const name = field(formData, "name", 80);
  const color = field(formData, "color", 7);
  if (!name) redirect(withMessage("/editorial/setup", "error", "Name the channel."));
  const db = tenantDb(ctx.resolved.id);
  if (await db.calendarChannel.findFirst({ where: { brandId: ctx.brand.id, name } })) redirect(withMessage("/editorial/setup", "error", `${name} already exists.`));
  const created = await db.calendarChannel.create({
    data: { organizationId: ctx.resolved.id, brandId: ctx.brand.id, name, color: isHexColor(color) ? color : "#27455c" },
    select: { id: true },
  });
  await appendOrgAudit(ctx.resolved.id, { actorId: ctx.actorId, action: "calendar.channel.created", targetType: "calendar_channel", targetId: created.id });
  redirect(withMessage("/editorial/setup", "notice", `${name} added.`));
}

export async function deleteChannelAction(formData: FormData) {
  await assertAgentMay("delete", "editorial");
  const ctx = await calendarAction("editorial.write", "/editorial/setup");
  const id = field(formData, "channelId", 40);
  if (!UUID.test(id)) redirect("/editorial/setup");
  await tenantDb(ctx.resolved.id).calendarChannel.deleteMany({ where: { id, brandId: ctx.brand.id } });
  await appendOrgAudit(ctx.resolved.id, { actorId: ctx.actorId, action: "calendar.channel.deleted", targetType: "calendar_channel", targetId: id });
  redirect(withMessage("/editorial/setup", "notice", "Channel removed. Events keep the name they had."));
}

export type AssistState = { status: "idle" | "ok" | "unavailable" | "failed" | "todo"; text?: string; reason?: string };

/** Writing assist on an issue: the AI drafts from the editor's prompt. It never invents stats. */
export async function issueAssistAction(_prev: AssistState, formData: FormData): Promise<AssistState> {
  const ctx = await calendarAction("editorial.write");
  const issue = await ownIssue(ctx, field(formData, "issueId", 40));
  const prompt = field(formData, "prompt", 4000);
  const context = [brandPromptContext(brandProfile(ctx.brand)), issue.body ? `Current draft:\n${issue.body.slice(0, 12000)}` : ""].filter(Boolean).join("\n\n");
  const result = await writingAssist({ organizationId: ctx.resolved.id, issueTitle: issue.title, prompt: prompt ? `${context}\n\nRequest: ${prompt}` : "" }, (request) => runText({ ...request, feature: "editorial.writing-assist" }));
  if (result.status === "ok") {
    await logAiUsage({ organizationId: ctx.resolved.id, moduleId: "editorial", feature: "calendar.issue.assist", actorId: ctx.actorId, usage: result.usage });
    return { status: "ok", text: result.text };
  }
  return { status: result.status, reason: result.reason };
}

const MAX_CSV_BYTES = 20 * 1024 * 1024;

export async function importStatsAction(formData: FormData) {
  const ctx = await calendarAction("editorial.write", "/editorial/stats");
  if (!SEND_STATS_ENABLED) redirect("/editorial");
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) redirect(withMessage("/editorial/stats", "error", "Choose a CSV file."));
  if (file.size > MAX_CSV_BYTES) redirect(withMessage("/editorial/stats", "error", "That file is over 20 MB."));
  const csv = await file.text();
  const header = parseCsv(csv.slice(0, 200_000))[0] ?? [];
  const mapping = mappingFromForm(formData, header.length);
  const missing = missingRequired(mapping);
  if (missing.length) redirect(withMessage("/editorial/stats", "error", `Choose a column for: ${missing.join(", ")}.`));
  const rateFormat = field(formData, "rateFormat", 10) === "ratio" ? "ratio" : "percent";
  const result = await importStats({ organizationId: ctx.resolved.id, brandId: ctx.brand.id, actorId: ctx.actorId, filename: file.name, csv, mapping, rateFormat });
  await appendOrgAudit(ctx.resolved.id, { actorId: ctx.actorId, action: "calendar.stats.imported", targetType: "calendar_stat_import", targetId: result.id, metadata: { rows: result.rows, matched: result.matched } });
  after(async () => {
    for (const issueId of result.matchedIssueIds.slice(0, 300)) await teachIssue({ organizationId: ctx.resolved.id, brandId: ctx.brand.id, issueId, actorId: ctx.actorId });
  });
  redirect(withMessage(`/editorial/stats?import=${result.id}`, "notice", `Matched ${result.matched} of ${result.rows} rows to issues.`));
}

export async function regenerateWhatsWorkingAction() {
  const ctx = await calendarAction("editorial.write", "/editorial/whats-working");
  if (!WHATS_WORKING_ENABLED) redirect("/editorial");
  const db = tenantDb(ctx.resolved.id);
  const busy = await db.calendarInsight.findFirst({ where: { brandId: ctx.brand.id, status: { in: ["QUEUED", "RUNNING"] }, updatedAt: { gt: new Date(Date.now() - 10 * 60 * 1000) } } });
  if (busy) redirect("/editorial/whats-working");
  const insight = await db.calendarInsight.create({
    data: { organizationId: ctx.resolved.id, brandId: ctx.brand.id, windowDays: WINDOW_DAYS, createdById: ctx.actorId },
    select: { id: true },
  });
  await appendOrgAudit(ctx.resolved.id, { actorId: ctx.actorId, action: "calendar.whats-working.generated", targetType: "calendar_insight", targetId: insight.id });
  after(() => runWhatsWorking({ organizationId: ctx.resolved.id, brand: ctx.brand, insightId: insight.id, actorId: ctx.actorId }));
  redirect("/editorial/whats-working");
}
