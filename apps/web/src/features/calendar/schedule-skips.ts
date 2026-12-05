import { appendOrgAudit, tenantDb } from "@pubcommand/db";
import type { ItemCategory } from "../../../../../modules/editorial/categories";
import type { CalendarScope } from "./records";
import { syncScheduleFeedSafely } from "./schedule-feed";

/**
 * Skipped schedule dates (editorial_schedule_skips), as Calendar → Planner adds and undoes them. With Add to Calendar
 * on, the publication's linked items follow at once: a skipped date loses its untouched item (and an Indefinite
 * schedule's next one comes in); an undone skip gets its item back. The caller has checked editorial.write and that
 * the publication is the brand's.
 */
export async function addScheduleSkip(scope: CalendarScope, publicationId: string, category: ItemCategory, date: string, reason: string | null): Promise<void> {
  const db = tenantDb(scope.organizationId);
  const skipDate = new Date(`${date}T00:00:00Z`);
  const existing = await db.editorialScheduleSkip.findFirst({ where: { calendarPublicationId: publicationId, category, skipDate }, select: { id: true } });
  if (!existing) {
    try {
      const skip = await db.editorialScheduleSkip.create({
        data: { organizationId: scope.organizationId, brandId: scope.brandId, calendarPublicationId: publicationId, category, skipDate, reason, createdById: scope.actorId },
        select: { id: true },
      });
      await appendOrgAudit(scope.organizationId, { actorId: scope.actorId, action: "calendar.schedule_skip.created", targetType: "editorial_schedule_skip", targetId: skip.id, metadata: { publicationId, category, date } });
    } catch (error) {
      // Someone skipped the same date at the same moment: it is skipped, which is what was asked.
      if ((error as { code?: string } | null)?.code !== "P2002") throw error;
    }
  }
  await syncScheduleFeedSafely(scope.organizationId, { publicationIds: [publicationId], actorId: scope.actorId, reason: "skip" });
}

/** Undo a skipped date of the brand: the slot is open again (and gets its linked item back with Add to Calendar). */
export async function removeScheduleSkip(scope: CalendarScope, skipId: string): Promise<boolean> {
  const db = tenantDb(scope.organizationId);
  const skip = await db.editorialScheduleSkip.findFirst({ where: { id: skipId, brandId: scope.brandId }, select: { id: true, calendarPublicationId: true, category: true, skipDate: true } });
  if (!skip) return false;
  await db.editorialScheduleSkip.deleteMany({ where: { id: skip.id } });
  await appendOrgAudit(scope.organizationId, {
    actorId: scope.actorId,
    action: "calendar.schedule_skip.removed",
    targetType: "editorial_schedule_skip",
    targetId: skip.id,
    metadata: { publicationId: skip.calendarPublicationId, category: skip.category, date: skip.skipDate.toISOString().slice(0, 10) },
  });
  await syncScheduleFeedSafely(scope.organizationId, { publicationIds: [skip.calendarPublicationId], actorId: scope.actorId, reason: "skip" });
  return true;
}
