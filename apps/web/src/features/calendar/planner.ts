import { tenantDb } from "@pubcommand/db";
import { guruNames } from "./registry-links";
import { toDay } from "../../../../../modules/editorial/dates";
import { buildPlanner, type Planner, type PlannerPublication } from "../../../../../modules/editorial/planner";
import { ITEM_CATEGORY_PLURALS, itemCategoryOf, type ItemCategory } from "../../../../../modules/editorial/categories";
import { hasSlots, parseSchedules, scheduleSummary, sendTimeLabel } from "../../../../../modules/editorial/schedule";

/** A publication row's header in the planner. */
export type PlannerPubMeta = PlannerPublication & {
  /** The Issue schedule ("Weekdays, Mon–Fri"; "No schedule"). */
  summary: string;
  /** The Issue schedule's send time. */
  sendTime: string;
  /** Each category's send time ("" when none), for the plan dialog. */
  sendTimes: Record<ItemCategory, string>;
  /** The Update and Livestream schedules that are set: "Updates: Every Tuesday · 3:00 p.m. ET". */
  others: string[];
  usualWriter: string | null;
};

/**
 * Loads one brand's Editorial planner for a range: its publications' schedules (Publication Setup),
 * the issues in the range (calendar_issues, matched by publication code and mail date), the dates
 * someone skipped and the live events (calendar events of type Editorial event / Paid fulfillment).
 */
export async function loadPlanner(organizationId: string, brandId: string, range: { from: string; to: string; today: string }): Promise<{ planner: Planner; publications: PlannerPubMeta[]; writers: string[] }> {
  const db = tenantDb(organizationId);
  const from = new Date(`${range.from}T00:00:00Z`);
  const to = new Date(`${range.to}T00:00:00Z`);
  const [pubs, issues, skips, events, editors] = await Promise.all([
    db.calendarPublication.findMany({
      where: { brandId, deletedAt: null, active: true },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: { id: true, code: true, name: true, color: true, publishingSchedule: true, scheduleWriter: { select: { name: true, deletedAt: true } } },
    }),
    db.calendarIssue.findMany({
      // A Promo Launch fills no schedule slot (categories.ts).
      where: { brandId, deletedAt: null, issueType: { not: "promo_launch" }, mailDate: { gte: from, lte: to } },
      orderBy: [{ mailDate: "asc" }, { createdAt: "asc" }],
      select: { id: true, publicationCode: true, mailDate: true, title: true, status: true, issueType: true, writer: true, guruId: true, subjectLines: true, schedulePublicationId: true, scheduleTouchedAt: true },
      take: 3000,
    }),
    db.editorialScheduleSkip.findMany({
      where: { brandId, skipDate: { gte: from, lte: to } },
      select: { id: true, calendarPublicationId: true, category: true, skipDate: true, reason: true },
    }),
    db.calendarEvent.findMany({
      where: { brandId, deletedAt: null, eventDate: { gte: from, lte: to } },
      select: { id: true, name: true, eventType: true, eventDate: true, startTime: true },
      take: 500,
    }),
    db.pubEditor.findMany({ where: { brandId, deletedAt: null }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { name: true } }),
  ]);
  const publications: PlannerPubMeta[] = pubs.map((p) => {
    const schedules = parseSchedules(p.publishingSchedule);
    return {
      id: p.id,
      code: p.code,
      name: p.name,
      color: p.color,
      schedules,
      summary: scheduleSummary(schedules.issue),
      sendTime: sendTimeLabel(schedules.issue),
      sendTimes: { issue: sendTimeLabel(schedules.issue), update: sendTimeLabel(schedules.update), livestream: sendTimeLabel(schedules.livestream) },
      others: (["update", "livestream"] as const)
        .filter((c) => hasSlots(schedules[c]))
        .map((c) => `${ITEM_CATEGORY_PLURALS[c]}: ${[scheduleSummary(schedules[c]), sendTimeLabel(schedules[c])].filter(Boolean).join(" · ")}`),
      usualWriter: p.scheduleWriter && !p.scheduleWriter.deletedAt ? p.scheduleWriter.name : null,
    };
  });
  // The writer is the linked registry guru's name (read now), else the typed writer.
  const gurus = await guruNames(issues.map((i) => i.guruId));
  const planner = buildPlanner({
    publications,
    issues: issues.map((i) => ({
      id: i.id,
      publicationCode: i.publicationCode,
      mailDate: toDay(i.mailDate)!,
      title: i.title,
      status: i.status,
      category: itemCategoryOf(i.issueType),
      writer: (i.guruId ? gurus.get(i.guruId) : null) ?? i.writer,
      subject: i.subjectLines[0] ?? null,
      // The schedule put it there and nobody has changed it yet: the slot still needs planning.
      fromScheduleUntouched: Boolean(i.schedulePublicationId && !i.scheduleTouchedAt),
    })),
    skips: skips.map((s) => ({ id: s.id, publicationId: s.calendarPublicationId, category: itemCategoryOf(s.category), date: toDay(s.skipDate)!, reason: s.reason })),
    events: events.filter((e) => e.eventDate).map((e) => ({ id: e.id, name: e.name, eventType: e.eventType, date: toDay(e.eventDate)!, startTime: e.startTime })),
    from: range.from,
    to: range.to,
    today: range.today,
  });
  return { planner, publications, writers: editors.map((e) => e.name) };
}
