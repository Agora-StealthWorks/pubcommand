import { tenantDb } from "@pubcommand/db";
import { fromDay, toDay } from "../../../../../../modules/editorial/dates";
import { effectiveStages, ideaStageId, projectDate } from "../../../../../../modules/editorial/projects";
import type { LaunchSource } from "../../../../../../modules/editorial/sync";
import { loadStageRows, publicationInfo } from "../../promo-projects/data";

/**
 * Promo launch dates for Calendar sync and the subscribe feed, read in one place: promo projects (promo_projects)
 * with their promo's title and the registry publication's code.
 *
 * The date is the launch date, else the targeted date (marked estimated). Left out: projects taken off the Calendar,
 * the Idea stage (the first stage of the brand's list) and every closed stage (Complete, Tabled, Cancelled, a closed
 * launch stage), by the stage's flags, so renaming a stage changes nothing. `launchEventId` is the project's launch event; the feed shows the launch once (as a
 * launch), so that event is left out of the events.
 *
 * `id` keeps the old calendar promo's id for projects made by the switch-over, so feed and synced items keep their
 * UID; `projectId` is for the link. By name only: no copy, drafts or notes ever leave PubCommand.
 */
export type LaunchDate = LaunchSource & { brandId: string; projectId: string; launchEventId: string | null };

export async function loadLaunchDates(organizationId: string, brandIds: string[], from: string, to: string): Promise<LaunchDate[]> {
  if (!brandIds.length) return [];
  const f = fromDay(from)!;
  const t = fromDay(to)!;
  const [rows, stageRows] = await Promise.all([
    tenantDb(organizationId).promoProject.findMany({
      // draft-promos: a project's promo is a draft until launch; its title is shown on purpose (the launch date is
      // the point of the feed). Nothing else of the draft (copy, notes) is read.
      where: {
        brandId: { in: brandIds },
        deletedAt: null,
        OR: [{ launchDate: { gte: f, lte: t } }, { launchDate: null, targetedDate: { gte: f, lte: t } }],
      },
      select: {
        id: true,
        brandId: true,
        stageId: true,
        launchDate: true,
        targetedDate: true,
        launchEstimated: true,
        launchEventId: true,
        legacyCalendarPromoId: true,
        updatedAt: true,
        promo: { select: { title: true, publicationRefId: true, updatedAt: true } },
      },
      orderBy: [{ launchDate: { sort: "asc", nulls: "last" } }, { targetedDate: { sort: "asc", nulls: "last" } }],
      take: 2000,
    }),
    loadStageRows(organizationId),
  ]);
  const pubs = await publicationInfo(rows.map((r) => r.promo.publicationRefId));
  const lists = new Map(brandIds.map((id) => [id, effectiveStages(stageRows, id)]));
  const out: LaunchDate[] = [];
  for (const r of rows) {
    const stage = stageRows.find((s) => s.id === r.stageId);
    if (!stage || stage.isClosed || stage.id === ideaStageId(lists.get(r.brandId) ?? [])) continue;
    const date = projectDate({ launchDate: toDay(r.launchDate), targetedDate: toDay(r.targetedDate), launchEstimated: r.launchEstimated });
    if (!date.day) continue;
    out.push({
      id: r.legacyCalendarPromoId ?? r.id,
      projectId: r.id,
      brandId: r.brandId,
      name: r.promo.title,
      publicationCode: (r.promo.publicationRefId && pubs.get(r.promo.publicationRefId)?.code) || null,
      launchDate: date.day,
      estimated: date.estimated,
      launchEventId: r.launchEventId,
      updatedAt: r.promo.updatedAt > r.updatedAt ? r.promo.updatedAt : r.updatedAt,
    });
  }
  return out.sort((a, b) => (a.launchDate ?? "").localeCompare(b.launchDate ?? ""));
}
