import { appendOrgAudit, tenantDb, type Prisma } from "@pubcommand/db";
import { frequencyLabel, hasSlots, parseSchedule, scheduleFromForm, scheduleSummary, type FormLike } from "../../../../../modules/editorial/schedule";
import { linkedEditorIds, scheduleRefresh, type PubsetupScope } from "./records";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Saves a publication's publishing schedule (Publication Setup → the record → Publishing schedule).
 * The schedule lives on the Publication Setup record; `frequency` is recomputed from it here, so
 * websites and Brain notes that read the frequency word follow the schedule. The usual writer must be
 * one of the brand's editors. The caller has checked pubsetup.manage in this brand (Publication Setup) or Calendar
 * settings (Settings → Calendar → Publishing schedules: settings.manage or editorial.settings).
 */
export async function savePublicationSchedule(scope: PubsetupScope, publicationId: string, form: FormLike): Promise<{ ok: true; summary: string } | { ok: false; error: string; /** The publication is not in this brand (or gone). */ notFound?: true }> {
  const db = tenantDb(scope.organizationId);
  const pub = UUID.test(publicationId)
    ? await db.calendarPublication.findFirst({ where: { id: publicationId, brandId: scope.brandId, deletedAt: null }, select: { id: true, frequency: true, publishingSchedule: true } })
    : null;
  if (!pub) return { ok: false, error: "That publication no longer exists.", notFound: true };
  const parsed = scheduleFromForm(form);
  if (!parsed.ok) return parsed;
  const schedule = parsed.schedule;

  const writerId = String(form.get("writerId") ?? "").trim();
  let scheduleWriterId: string | null = null;
  if (writerId) {
    const writer = UUID.test(writerId) ? await db.pubEditor.findFirst({ where: { id: writerId, brandId: scope.brandId, deletedAt: null }, select: { id: true } }) : null;
    if (!writer) return { ok: false, error: "That writer is no longer one of this brand's editors. Pick another." };
    scheduleWriterId = writer.id;
  }

  // A schedule with no slots ("No schedule") keeps the frequency text unless that text came from a schedule that had
  // slots (then it no longer says anything true), so the old typed text is never lost by saving "No schedule" again.
  const label = frequencyLabel(schedule);
  const frequency = label ?? (hasSlots(parseSchedule(pub.publishingSchedule)) ? null : pub.frequency);
  await db.calendarPublication.updateMany({
    where: { id: pub.id },
    data: { publishingSchedule: JSON.parse(JSON.stringify(schedule)) as Prisma.InputJsonValue, scheduleWriterId, frequency, updatedById: scope.actorId },
  });
  await appendOrgAudit(scope.organizationId, {
    actorId: scope.actorId,
    action: "pubsetup.publication.schedule_updated",
    targetType: "calendar_publication",
    targetId: pub.id,
    metadata: { kind: schedule.kind, holidays: schedule.holidays, aheadWeeks: schedule.aheadWeeks, writer: Boolean(scheduleWriterId) },
  });
  scheduleRefresh(scope, [pub.id], await linkedEditorIds(scope.organizationId, pub.id));
  return { ok: true, summary: scheduleSummary(schedule) };
}
