import { appendOrgAudit, rawPrisma, tenantDb, withOrgContext, Prisma } from "@pubcommand/db";
import { ITEM_CATEGORY_LABELS, parseItemCategory, type ItemCategory } from "../../../../../modules/editorial/categories";
import { frequencyLabel, hasSlots, parseSchedules, scheduleFromForm, scheduleSummary, schedulesJson, type FormLike } from "../../../../../modules/editorial/schedule";
import { syncScheduleFeedSafely } from "../calendar/schedule-feed";
import { linkedEditorIds, scheduleRefresh, type PubsetupScope } from "./records";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Saves one of a publication's publishing schedules (Publication Setup → the record → Publishing schedule, or
 * Settings → Calendar → Publishing schedules). A publication has up to one schedule per category (Issue, Update,
 * Livestream): the form's `category` (default issue) says which one this is, and the others are kept. The
 * schedules live on the Publication Setup record; `frequency` is the Issue schedule's word, recomputed when the
 * Issue schedule is saved, so websites and Brain notes that read the frequency word follow it. The usual writer
 * (one per publication, one of the brand's editors) changes only when the form sends `writerId`. The caller has
 * checked pubsetup.manage in this brand (Publication Setup) or Calendar settings (settings.manage or
 * editorial.settings).
 */
export async function savePublicationSchedule(
  scope: PubsetupScope,
  publicationId: string,
  form: FormLike,
): Promise<{ ok: true; summary: string; category: ItemCategory } | { ok: false; error: string; /** The publication is not in this brand (or gone). */ notFound?: true }> {
  const db = tenantDb(scope.organizationId);
  const pub = UUID.test(publicationId)
    ? await db.calendarPublication.findFirst({ where: { id: publicationId, brandId: scope.brandId, deletedAt: null }, select: { id: true, frequency: true, publishingSchedule: true, scheduleWriterId: true } })
    : null;
  if (!pub) return { ok: false, error: "That publication no longer exists.", notFound: true };
  const rawCategory = String(form.get("category") ?? "").trim();
  const category = rawCategory ? parseItemCategory(rawCategory) : "issue";
  if (!category) return { ok: false, error: "Pick Issue, Update or Livestream." };
  const parsed = scheduleFromForm(form);
  if (!parsed.ok) return parsed;
  const schedule = parsed.schedule;

  const writerField = form.get("writerId");
  let scheduleWriterId: string | null = pub.scheduleWriterId;
  if (writerField !== null && writerField !== undefined) {
    const writerId = String(writerField).trim();
    scheduleWriterId = null;
    if (writerId) {
      const writer = UUID.test(writerId) ? await db.pubEditor.findFirst({ where: { id: writerId, brandId: scope.brandId, deletedAt: null }, select: { id: true } }) : null;
      if (!writer) return { ok: false, error: "That writer is no longer one of this brand's editors. Pick another." };
      scheduleWriterId = writer.id;
    }
  }

  // Lock the row and read the schedules again inside one transaction, so two people saving different categories at
  // the same time never overwrite each other's part.
  const saved = await withOrgContext(rawPrisma(), scope.organizationId, async (tx) => {
    await tx.$queryRaw`SELECT id FROM calendar_publications WHERE id = ${pub.id}::uuid AND organization_id = ${scope.organizationId}::uuid FOR UPDATE`;
    const current = await tx.calendarPublication.findFirst({ where: { id: pub.id, organizationId: scope.organizationId }, select: { frequency: true, publishingSchedule: true } });
    if (!current) return null;
    const before = parseSchedules(current.publishingSchedule);
    // "Not scheduled" for an Update or Livestream removes it; the Issue schedule keeps "No schedule" (and its note,
    // where an old free-text frequency lands).
    const keep = category === "issue" || schedule.kind !== "none" || Boolean(schedule.note);
    const all = { ...before, [category]: keep ? schedule : null };
    const json = schedulesJson(all);
    // A schedule with no slots ("No schedule") keeps the frequency text unless that text came from a schedule that had
    // slots (then it no longer says anything true), so the old typed text is never lost by saving "No schedule" again.
    const frequency = category === "issue" ? (frequencyLabel(schedule) ?? (hasSlots(before.issue) ? null : current.frequency)) : current.frequency;
    await tx.calendarPublication.updateMany({
      where: { id: pub.id, organizationId: scope.organizationId },
      data: { publishingSchedule: json ? (JSON.parse(JSON.stringify(json)) as Prisma.InputJsonValue) : Prisma.DbNull, scheduleWriterId, frequency, updatedById: scope.actorId },
    });
    const feedOn = (s: typeof all) => Object.values(s).some((x) => Boolean(x?.addToCalendar));
    return { keep, wasOnCalendar: Boolean(before[category]?.addToCalendar), feed: feedOn(before) || feedOn(all) };
  });
  if (!saved) return { ok: false, error: "That publication no longer exists.", notFound: true };
  const { keep, wasOnCalendar, feed } = saved;
  const onCalendar = keep && schedule.addToCalendar;
  await appendOrgAudit(scope.organizationId, {
    actorId: scope.actorId,
    action: "pubsetup.publication.schedule_updated",
    targetType: "calendar_publication",
    targetId: pub.id,
    metadata: { category, kind: keep ? schedule.kind : "none", holidays: schedule.holidays, aheadWeeks: schedule.aheadWeeks, writer: Boolean(scheduleWriterId), addToCalendar: onCalendar },
  });
  if (onCalendar !== wasOnCalendar) {
    await appendOrgAudit(scope.organizationId, {
      actorId: scope.actorId,
      action: onCalendar ? "pubsetup.publication.schedule_calendar_on" : "pubsetup.publication.schedule_calendar_off",
      targetType: "calendar_publication",
      targetId: pub.id,
      metadata: { category },
    });
  }
  // "Add to Calendar": the linked calendar items follow the schedule now (created, moved, updated or removed).
  if (feed) await syncScheduleFeedSafely(scope.organizationId, { publicationIds: [pub.id], actorId: scope.actorId, reason: "schedule" });
  scheduleRefresh(scope, [pub.id], await linkedEditorIds(scope.organizationId, pub.id));
  const summary = scheduleSummary(schedule);
  return { ok: true, category, summary: category === "issue" ? summary : `${ITEM_CATEGORY_LABELS[category]} · ${hasSlots(schedule) ? summary : "Not scheduled"}` };
}
