import { defineJob } from "@/lib/jobs/types";
import { RETITLE_CAPTURES_JOB, retitleCaptures } from "@/features/promo-model/retitle-captures";

/**
 * Promo Model: rename VidRipper / Intel video and Intel email promos still titled by their headline to their creative
 * code (features/promo-model/retitle-captures.ts). Promos with no creative code, or a title a person changed, are left
 * as they are. Each rename is audited (promo.updated). Manual only (Usage → Jobs → Run now, MCP run_job); dry run
 * supported: the counts and examples, nothing written.
 */
export const promoModelRetitleCaptures = defineJob({
  name: RETITLE_CAPTURES_JOB,
  description: "Promo Model: rename captured promos (VidRipper, Intel email) still titled by their headline to their creative code. Manual only; dry run supported.",
  // Manual only: the schedule slot is a no-op.
  schedule: "0 0 1 1 *",
  acceptsDryRun: true,
  timeoutMs: 15 * 60_000,
  async run(ctx) {
    if (ctx.trigger !== "manual") return { idle: "manual only" };
    const r = await retitleCaptures({ dryRun: ctx.dryRun === true });
    ctx.log(`${r.dryRun ? "Dry run (nothing written): " : ""}${r.checked} captured promos checked; ${r.renamed} ${r.dryRun ? "would be renamed" : "renamed"} to their creative code; ${r.noCode} titled by their headline but with no creative code (left); ${r.notHeadline} already named.`);
    for (const e of r.examples.slice(0, 10)) ctx.log(`“${e.from}” → ${e.to}`);
    return r;
  },
});
