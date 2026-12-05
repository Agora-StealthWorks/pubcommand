import { rawPrisma, tenantDb } from "@pubcommand/db";
import { defineJob } from "@/lib/jobs/types";
import { writeDigest } from "@/features/aggregator/pipeline";
import { easternDay } from "../../../../modules/aggregator/feed";

/** Writes each feed's daily summary at the feed's summary hour (Eastern), once per day. */
export const aggregatorDigest = defineJob({
  name: "aggregator.digest",
  description: "Write each Content Aggregator feed's daily summary at its summary hour.",
  schedule: "5 * * * *",
  async run() {
    const now = new Date();
    const { day, hour } = easternDay(now);
    const orgs = await rawPrisma().organization.findMany({ where: { deletedAt: null }, select: { id: true } });
    let written = 0;
    for (const org of orgs) {
      const db = tenantDb(org.id);
      const feeds = await db.aggregatorFeed.findMany({ where: { deletedAt: null, status: { not: "ENDED" }, digestHour: hour }, select: { id: true } });
      for (const feed of feeds) {
        if (await db.aggregatorDigest.count({ where: { feedId: feed.id, day } })) continue;
        if (await writeDigest(org.id, feed.id, now)) written += 1;
      }
    }
    return { written };
  },
});
