import { rawPrisma, tenantDb } from "@pubcommand/db";
import { defineJob } from "@/lib/jobs/types";
import { runHistoryBatch } from "@/features/aggregator/pipeline";

/** Works through historical crawls one week at a time (a few feeds per tick). */
export const aggregatorHistory = defineJob({
  name: "aggregator.history",
  description: "Run Content Aggregator historical crawls, one week of each feed per tick.",
  schedule: "*/15 * * * *",
  timeoutMs: 14 * 60_000,
  async run() {
    const orgs = await rawPrisma().organization.findMany({ where: { deletedAt: null }, select: { id: true } });
    let batches = 0;
    let finished = 0;
    for (const org of orgs) {
      const feeds = await tenantDb(org.id).aggregatorFeed.findMany({ where: { deletedAt: null, historyStatus: { in: ["QUEUED", "RUNNING"] } }, select: { id: true }, take: 3 });
      for (const feed of feeds) {
        const result = await runHistoryBatch(org.id, feed.id);
        if (result !== "skipped") batches += 1;
        if (result === "done") finished += 1;
        if (batches >= 4) return { batches, finished };
      }
    }
    return { batches, finished };
  },
});
