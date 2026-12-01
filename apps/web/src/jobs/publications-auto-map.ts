import { defineJob } from "@/lib/jobs/types";
import { AUTO_MAP_JOB, runAutoMap } from "@/features/publications/auto-map";

/**
 * Publications: map gurus and publications as well as the data allows (features/publications/auto-map-core.ts).
 * Sets a guru's one publisher from its links (most links, editor links double) or the curated list, upgrades
 * contributor links to editor (Publication Setup editor, name in the publication, only guru), fills a missing pub
 * code from the publication's lists or from Reporting's products (the item code of the products sold under its name
 * by its publisher), and a missing funnel from Reporting's pub types. Never overwrites what a person set; idempotent;
 * each change audited. Manual only, with a dry run (MCP run_job with dryRun true, or Usage → Jobs → Run now). The
 * schedule slot is a no-op.
 */
export const publicationsAutoMap = defineJob({
  name: AUTO_MAP_JOB,
  description: "Publications: set guru publishers, Editor roles, missing pub codes (lists, Reporting) and funnels (Reporting) where the data is clear; the rest goes to Needs mapping (manual only, dry run supported, idempotent).",
  schedule: "0 0 1 1 *",
  acceptsDryRun: true,
  timeoutMs: 20 * 60_000,
  async run(ctx) {
    if (ctx.trigger !== "manual") return { idle: "manual only" };
    const { plan, ...r } = await runAutoMap({ dryRun: ctx.dryRun === true });
    ctx.log(
      `${r.dryRun ? "Dry run (nothing written): would set" : "Set"} ${r.publishersSet} guru publishers (${r.publishersFromLinks} from links, ${r.publishersCurated} curated), ` +
        `${r.rolesUpgraded} contributor → editor, ${r.codesSet} pub codes (${r.codesFromLists} from lists, ${r.codesFromReporting} from Reporting), ${r.funnelsSet} funnels from Reporting; ` +
        `${r.skippedChanged} skipped (changed meanwhile). ` +
        `Needs mapping: ${r.reviewGurus} gurus, ${r.reviewPublications} publications, ${r.reviewProducts} Reporting products, ${r.reviewAffiliates} Reporting affiliates. ` +
        `${r.curatedOverridden} curated suggestions overruled by links; ${r.notesRefreshed} Brain notes refreshed.`,
    );
    const unmatched = plan.reviewAffiliates.slice(0, 25).map((a) => `${a.affiliate} (${a.rows} rows${a.suggestion ? `; maybe ${a.suggestion.name}` : ""})`);
    if (unmatched.length) ctx.log(`Reporting affiliates with no publisher (add the name as an alias in Publications): ${unmatched.join("; ")}.`);
    return r;
  },
});
