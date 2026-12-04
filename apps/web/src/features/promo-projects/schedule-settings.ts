import { tenantDb } from "@pubcommand/db";
import { ITEM_CATEGORY_PLURALS } from "../../../../../modules/editorial/categories";
import { hasSlots, parseSchedules, scheduleWords, sendTimeLabel, type PublishingSchedule, type PublishingSchedules } from "../../../../../modules/editorial/schedule";

export type ScheduleRow = {
  id: string;
  code: string;
  name: string;
  color: string;
  /** The Issue schedule (the row's columns). */
  schedule: PublishingSchedule | null;
  /** Every category's schedule (Issue, Update, Livestream), for the editor. */
  schedules: PublishingSchedules;
  /** "Weekdays", "Tue & Thu", "No schedule"… (the Issue schedule). */
  words: string;
  /** The Update and Livestream schedules that are set, in plain words: "Updates: Every day · 3:00 p.m. ET". */
  others: string[];
  sendTime: string;
  writerId: string | null;
  writer: string | null;
  /** The old free-text frequency, shown in the editor when no schedule was ever saved. */
  legacyFrequency: string | null;
};

/**
 * Settings → Calendar → Publishing schedules: one brand's publications with their schedules (one per category, kept
 * on each Publication Setup record) and the brand's editors, who can be a publication's usual writer.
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
    const schedules = parseSchedules(p.publishingSchedule);
    const schedule = schedules.issue;
    const writer = p.scheduleWriter && !p.scheduleWriter.deletedAt ? p.scheduleWriter.name : null;
    return {
      id: p.id,
      code: p.code,
      name: p.name,
      color: p.color,
      schedule,
      schedules,
      words: scheduleWords(schedule),
      others: (["update", "livestream"] as const)
        .filter((c) => hasSlots(schedules[c]))
        .map((c) => `${ITEM_CATEGORY_PLURALS[c]}: ${[scheduleWords(schedules[c]), sendTimeLabel(schedules[c])].filter(Boolean).join(" · ")}`),
      sendTime: sendTimeLabel(schedule),
      writerId: writer ? p.scheduleWriterId : null,
      writer,
      legacyFrequency: schedule ? null : p.frequency,
    };
  });
  return { rows, writers: editors };
}
