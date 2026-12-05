import { appendOrgAudit, rawPrisma, tenantDb } from "@pubcommand/db";
import { defineJob } from "@/lib/jobs/types";
import { tidyDataTypes } from "@/features/aggregator/pipeline";

/** Ends feeds past their end date and keeps each live feed's data types organized. */
export const aggregatorTidy = defineJob({
  name: "aggregator.tidy",
  description: "End Content Aggregator feeds past their end date and merge duplicate data types.",
  schedule: "40 2 * * *",
  async run() {
    const now = new Date();
    const orgs = await rawPrisma().organization.findMany({ where: { deletedAt: null }, select: { id: true } });
    let ended = 0;
    let merged = 0;
    for (const org of orgs) {
      const db = tenantDb(org.id);
      const expired = await db.aggregatorFeed.findMany({ where: { deletedAt: null, status: { not: "ENDED" }, endsAt: { lte: now } }, select: { id: true } });
      for (const feed of expired) {
        const result = await db.aggregatorFeed.updateMany({ where: { id: feed.id, status: { not: "ENDED" } }, data: { status: "ENDED", nextRunAt: null } });
        if (result.count) {
          ended += 1;
          await appendOrgAudit(org.id, { actorId: null, action: "aggregator.feed.ended", targetType: "aggregator_feed", targetId: feed.id });
        }
      }
      const live = await db.aggregatorFeed.findMany({ where: { deletedAt: null, status: "ACTIVE" }, select: { id: true } });
      for (const feed of live) merged += await tidyDataTypes(org.id, feed.id);
    }
    return { ended, merged };
  },
});
