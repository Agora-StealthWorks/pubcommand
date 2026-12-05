import { rawPrisma, tenantDb } from "@pubcommand/db";
import { defineJob } from "@/lib/jobs/types";
import { runFeed } from "@/features/aggregator/pipeline";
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
    const orgs = await rawPrisma().organization.findMany({ where: { deletedAt: null }, select: { id: true } });
    const due: { organizationId: string; feedId: string }[] = [];
    for (const org of orgs) {
      const feeds = await tenantDb(org.id).aggregatorFeed.findMany({
        where: { deletedAt: null, status: "ACTIVE", frequency: { not: "MANUAL" }, engine: { not: "GROKBOT" }, OR: [{ nextRunAt: null }, { nextRunAt: { lte: now } }] },
        select: { id: true, status: true, frequency: true, nextRunAt: true, endsAt: true, engine: true, deletedAt: true },
        orderBy: { nextRunAt: { sort: "asc", nulls: "first" } },
        take: PER_TICK,
      });
      for (const feed of feeds) if (isDue(feed, now)) due.push({ organizationId: org.id, feedId: feed.id });
    }
    let added = 0;
    let runs = 0;
    const queue = due.slice(0, PER_TICK);
    while (queue.length) {
      const batch = queue.splice(0, PARALLEL);
      const results = await Promise.all(batch.map((item) => runFeed({ ...item, kind: "scheduled", actorId: null })));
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
