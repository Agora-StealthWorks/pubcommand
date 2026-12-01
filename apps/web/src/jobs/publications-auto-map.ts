import { defineJob } from "@/lib/jobs/types";
import { AUTO_MAP_JOB, runAutoMap } from "@/features/publications/auto-map";

/**
 * Publications: map gurus and publications as well as the data allows (features/publications/auto-map-core.ts).
 * Sets a guru's one publisher from its links (most links, editor links double) or the curated list, upgrades
 * contributor links to editor (Publication Setup editor, name in the publication, only guru), and fills a missing pub
 * code from the publication's lists. Never overwrites what a person set; idempotent; each change audited. Manual only,
 * with a dry run (MCP run_job with dryRun true, or Usage → Jobs → Run now). The schedule slot is a no-op.
 */
export const publicationsAutoMap = defineJob({
  name: AUTO_MAP_JOB,
  description: "Publications: set guru publishers, Editor roles and missing pub codes where the data is clear; the rest goes to Needs mapping (manual only, dry run supported, idempotent).",
  schedule: "0 0 1 1 *",
  acceptsDryRun: true,
  timeoutMs: 20 * 60_000,
  async run(ctx) {
    if (ctx.trigger !== "manual") return { idle: "manual only" };
    const { plan: _plan, ...r } = await runAutoMap({ dryRun: ctx.dryRun === true });
    ctx.log(
      `${r.dryRun ? "Dry run (nothing written): would set" : "Set"} ${r.publishersSet} guru publishers (${r.publishersFromLinks} from links, ${r.publishersCurated} curated), ` +
        `${r.rolesUpgraded} contributor → editor, ${r.codesSet} pub codes; ${r.skippedChanged} skipped (changed meanwhile). ` +
        `Needs mapping: ${r.reviewGurus} gurus, ${r.reviewPublications} publications. ${r.curatedOverridden} curated suggestions overruled by links; ${r.notesRefreshed} Brain notes refreshed.`,
    );
    return r;
  },
});
