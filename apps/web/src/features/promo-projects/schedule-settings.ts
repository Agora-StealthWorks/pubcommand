import { tenantDb } from "@pubcommand/db";
import { parseSchedule, scheduleWords, sendTimeLabel, type PublishingSchedule } from "../../../../../modules/editorial/schedule";

export type ScheduleRow = {
  id: string;
  code: string;
  name: string;
  color: string;
  schedule: PublishingSchedule | null;
  /** "Weekdays", "Tue & Thu", "No schedule"… */
  words: string;
  sendTime: string;
  writerId: string | null;
  writer: string | null;
  /** The old free-text frequency, shown in the editor when no schedule was ever saved. */
  legacyFrequency: string | null;
};

/**
 * Settings → Calendar → Publishing schedules: one brand's publications with their schedules (kept on each
 * Publication Setup record) and the brand's editors, who can be a publication's usual writer.
 */
export async function loadScheduleRows(organizationId: string, brandId: string): Promise<{ rows: ScheduleRow[]; writers: { id: string; name: string }[] }> {
  const db = tenantDb(organizationId);
  const [pubs, editors] = await Promise.all([
    db.calendarPublication.findMany({
      // The same publications the Editorial planner shows (live, not retired).
      where: { brandId, deletedAt: null, active: true },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: { id: true, code: true, name: true, color: true, frequency: true, publishingSchedule: true, scheduleWriterId: true, scheduleWriter: { select: { name: true, deletedAt: true } } },
    }),
    db.pubEditor.findMany({ where: { brandId, deletedAt: null }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }),
  ]);
  const rows = pubs.map((p): ScheduleRow => {
    const schedule = parseSchedule(p.publishingSchedule);
    const writer = p.scheduleWriter && !p.scheduleWriter.deletedAt ? p.scheduleWriter.name : null;
    return {
      id: p.id,
      code: p.code,
      name: p.name,
      color: p.color,
      schedule,
      words: scheduleWords(schedule),
      sendTime: sendTimeLabel(schedule),
      writerId: writer ? p.scheduleWriterId : null,
      writer,
      legacyFrequency: schedule ? null : p.frequency,
    };
  });
  return { rows, writers: editors };
}
