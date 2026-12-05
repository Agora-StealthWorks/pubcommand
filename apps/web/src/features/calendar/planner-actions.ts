"use server";

import { assertAgentMay } from "@/lib/auth";
import { appendOrgAudit, tenantDb } from "@pubcommand/db";
import { revalidatePath } from "next/cache";
import { isDay } from "../../../../../modules/editorial/dates";
import { ITEM_CATEGORY_LABELS, parseItemCategory } from "../../../../../modules/editorial/categories";
import { TOPIC_TBD } from "../../../../../modules/editorial/planner";
import { calendarAction, field, UUID, type CalendarCtx } from "./context";
import { loadOptions } from "./options";
import { createIssueRecord } from "./records";
import { syncScheduleFeed } from "./schedule-feed";

export type PlannerActionState = { ok: boolean; error?: string; message?: string; at?: number };

async function ownPublication(ctx: CalendarCtx, id: string) {
  return UUID.test(id) ? tenantDb(ctx.resolved.id).calendarPublication.findFirst({ where: { id, brandId: ctx.brand.id, deletedAt: null }, select: { id: true, code: true, name: true } }) : null;
}

/**
 * "Plan this issue" in Calendar → Planner: turns an open slot (or any date) into a real calendar
 * issue through the calendar's own save (records.ts: checks, audit log, Brain note). The topic can wait.
 */
export async function planIssueAction(_prev: PlannerActionState, formData: FormData): Promise<PlannerActionState> {
  const ctx = await calendarAction("editorial.write", "/editorial/planner");
  const pub = await ownPublication(ctx, field(formData, "publicationId", 40));
  if (!pub) return { ok: false, error: "Pick a publication." };
  const date = field(formData, "mailDate", 10);
  if (!isDay(date)) return { ok: false, error: "Pick the date it sends." };
  // The writer must be one of the brand's editors (or nobody yet): never free text from the form.
  const writer = field(formData, "writer", 120);
  if (writer && !(await tenantDb(ctx.resolved.id).pubEditor.findFirst({ where: { brandId: ctx.brand.id, deletedAt: null, name: writer }, select: { id: true } }))) {
    return { ok: false, error: "Pick a writer from the list (this brand's editors)." };
  }
  const options = await loadOptions(ctx.resolved.id, ctx.brand.id);
  const statuses = options["issue.status"];
  const form = new FormData();
  form.set("title", field(formData, "title", 200) || TOPIC_TBD);
  form.set("publicationCode", pub.code);
  form.set("mailDate", date);
  form.set("status", statuses.includes("Planned") ? "Planned" : (statuses[0] ?? "Planned"));
  // The slot's category (Issue, Update or Livestream): the new item fills that slot only.
  const category = parseItemCategory(field(formData, "issueType", 20)) ?? "issue";
  form.set("issueType", category);
  form.set("writer", writer);
  form.set("notes", field(formData, "notes", 10_000));
  const result = await createIssueRecord({ organizationId: ctx.resolved.id, brandId: ctx.brand.id, actorId: ctx.actorId }, form);
  if (!result.ok) return { ok: false, error: result.error };
  revalidatePath("/editorial/planner");
  return { ok: true, message: `${pub.name} ${ITEM_CATEGORY_LABELS[category].toLowerCase()} added to the calendar.`, at: Date.now() };
}

/** "Skip this date": no item of this category (Issue, Update or Livestream) for this publication that day. Undo removes the skip. */
export async function skipDateAction(_prev: PlannerActionState, formData: FormData): Promise<PlannerActionState> {
  const ctx = await calendarAction("editorial.write", "/editorial/planner");
  const pub = await ownPublication(ctx, field(formData, "publicationId", 40));
  if (!pub) return { ok: false, error: "That publication no longer exists." };
  const date = field(formData, "mailDate", 10);
  if (!isDay(date)) return { ok: false, error: "Pick a date." };
  const db = tenantDb(ctx.resolved.id);
  const skipDate = new Date(`${date}T00:00:00Z`);
  const category = parseItemCategory(field(formData, "category", 20)) ?? "issue";
  const existing = await db.editorialScheduleSkip.findFirst({ where: { calendarPublicationId: pub.id, category, skipDate }, select: { id: true } });
  if (!existing) {
    try {
      const skip = await db.editorialScheduleSkip.create({
        data: { organizationId: ctx.resolved.id, brandId: ctx.brand.id, calendarPublicationId: pub.id, category, skipDate, reason: field(formData, "reason", 300) || null, createdById: ctx.actorId },
        select: { id: true },
      });
      await appendOrgAudit(ctx.resolved.id, { actorId: ctx.actorId, action: "calendar.schedule_skip.created", targetType: "editorial_schedule_skip", targetId: skip.id, metadata: { publicationId: pub.id, category, date } });
    } catch (error) {
      // Someone skipped the same date at the same moment: it is skipped, which is what was asked.
      if ((error as { code?: string } | null)?.code !== "P2002") throw error;
    }
  }
  // Add to Calendar: a linked item nobody touched on that date is removed (and the next one comes in).
  await syncScheduleFeed(ctx.resolved.id, { publicationIds: [pub.id], actorId: ctx.actorId, reason: "skip" });
  revalidatePath("/editorial/planner");
  return { ok: true, message: `${pub.name} ${ITEM_CATEGORY_LABELS[category].toLowerCase()} skipped on that date.`, at: Date.now() };
}

/** The optional reason on a skipped date, typed on the skipped cell. */
export async function skipReasonAction(formData: FormData): Promise<void> {
  const ctx = await calendarAction("editorial.write", "/editorial/planner");
  const id = field(formData, "skipId", 40);
  if (!UUID.test(id)) return;
  const db = tenantDb(ctx.resolved.id);
  const skip = await db.editorialScheduleSkip.findFirst({ where: { id, brandId: ctx.brand.id }, select: { id: true } });
  if (!skip) return;
  await db.editorialScheduleSkip.updateMany({ where: { id: skip.id }, data: { reason: field(formData, "reason", 300) || null } });
  await appendOrgAudit(ctx.resolved.id, { actorId: ctx.actorId, action: "calendar.schedule_skip.updated", targetType: "editorial_schedule_skip", targetId: skip.id });
  revalidatePath("/editorial/planner");
}

/** Undo a skipped date: the slot shows as open again. */
export async function undoSkipAction(formData: FormData): Promise<void> {
  await assertAgentMay("delete", "editorial");
  const ctx = await calendarAction("editorial.write", "/editorial/planner");
  const id = field(formData, "skipId", 40);
  if (!UUID.test(id)) return;
  const db = tenantDb(ctx.resolved.id);
  const skip = await db.editorialScheduleSkip.findFirst({ where: { id, brandId: ctx.brand.id }, select: { id: true, calendarPublicationId: true, category: true, skipDate: true } });
  if (!skip) return;
  await db.editorialScheduleSkip.deleteMany({ where: { id: skip.id } });
  await appendOrgAudit(ctx.resolved.id, {
    actorId: ctx.actorId,
    action: "calendar.schedule_skip.removed",
    targetType: "editorial_schedule_skip",
    targetId: skip.id,
    metadata: { publicationId: skip.calendarPublicationId, category: skip.category, date:skip.skipDate.toISOString().slice(0, 10) },
  });
  // Add to Calendar: the date gets its linked item back.
  await syncScheduleFeed(ctx.resolved.id, { publicationIds: [skip.calendarPublicationId], actorId: ctx.actorId, reason: "skip" });
  revalidatePath("/editorial/planner");
}
