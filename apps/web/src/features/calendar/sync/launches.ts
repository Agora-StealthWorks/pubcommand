import { tenantDb } from "@pubcommand/db";
import { fromDay, toDay } from "../../../../../../modules/editorial/dates";
import type { LaunchSource } from "../../../../../../modules/editorial/sync";

/**
 * Promo launch dates for Calendar sync, read in one place so the switch from the Calendar's own promos
 * (calendar_promos) to promo projects (promo_projects + promos) changes only this file.
 *
 * Today: live calendar promos with a launch date. `launchEventId` is the launch event the Calendar made for the
 * promo; the feed shows the launch once (as a launch), so that event is left out of the events.
 * By name only: no copy, notes or draft links ever leave PubCommand.
 */
export type LaunchDate = LaunchSource & { brandId: string; launchEventId: string | null };

export async function loadLaunchDates(organizationId: string, brandIds: string[], from: string, to: string): Promise<LaunchDate[]> {
  if (!brandIds.length) return [];
  const rows = await tenantDb(organizationId).calendarPromo.findMany({
    where: { brandId: { in: brandIds }, deletedAt: null, launchDate: { gte: fromDay(from)!, lte: fromDay(to)! } },
    select: { id: true, brandId: true, name: true, product: true, launchDate: true, launchEstimated: true, launchEventId: true, updatedAt: true, publication: { select: { code: true } } },
    orderBy: { launchDate: "asc" },
    take: 2000,
  });
  return rows.map((r) => ({
    id: r.id,
    brandId: r.brandId,
    name: r.name,
    publicationCode: r.publication?.code ?? r.product ?? null,
    launchDate: toDay(r.launchDate),
    estimated: r.launchEstimated,
    launchEventId: r.launchEventId,
    updatedAt: r.updatedAt,
  }));
}
