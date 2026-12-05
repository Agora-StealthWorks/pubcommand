import { tenantDb } from "@pubcommand/db";
import { defineJob } from "@/lib/jobs/types";
import { aggregatorOrganizations, runFeed } from "@/features/aggregator/pipeline";
import { isDue } from "../../../../modules/aggregator/feed";

/** Feeds run at once per tick, and per tick in all: the rest wait for the next tick (their nextRunAt stays due). */
const PARALLEL = 3;
const PER_TICK = 9;

/** Collects new articles for every Content Aggregator feed whose next run is due. */
export const aggregatorCollect = defineJob({
  name: "aggregator.collect",
  description: "Collect new articles for Content Aggregator feeds that are due (web search, X, tracked sources).",
  schedule: "*/10 * * * *",
  timeoutMs: 14 * 60_000,
  async run(ctx) {
    const now = new Date();
    const orgs = await aggregatorOrganizations();
    const due: { organizationId: string; feedId: string; nextRunAt: Date | null }[] = [];
    for (const orgId of orgs) {
      const feeds = await tenantDb(orgId).aggregatorFeed.findMany({
        where: {
          deletedAt: null,
          status: "ACTIVE",
          frequency: { not: "MANUAL" },
          engine: { not: "GROKBOT" },
          AND: [{ OR: [{ nextRunAt: null }, { nextRunAt: { lte: now } }] }, { OR: [{ endsAt: null }, { endsAt: { gt: now } }] }],
        },
        select: { id: true, status: true, frequency: true, nextRunAt: true, endsAt: true, engine: true, deletedAt: true },
        orderBy: { nextRunAt: { sort: "asc", nulls: "first" } },
        take: PER_TICK,
      });
      for (const feed of feeds) if (isDue(feed, now)) due.push({ organizationId: orgId, feedId: feed.id, nextRunAt: feed.nextRunAt });
    }
    // Longest-waiting first across every organization, so one organization's many feeds cannot take every slot.
    due.sort((a, b) => (a.nextRunAt?.getTime() ?? 0) - (b.nextRunAt?.getTime() ?? 0));
    let added = 0;
    let runs = 0;
    const queue = due.slice(0, PER_TICK);
    while (queue.length) {
      const batch = queue.splice(0, PARALLEL);
      const results = await Promise.all(batch.map(({ organizationId, feedId }) => runFeed({ organizationId, feedId, kind: "scheduled", actorId: null })));
      for (const result of results) {
        if (!result) continue;
        runs += 1;
        added += result.added;
      }
    }
    ctx.log(`Ran ${runs} of ${due.length} due feeds.`);
    return { due: due.length, runs, added };
  },
});
