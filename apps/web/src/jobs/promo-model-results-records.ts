import { defineJob } from "@/lib/jobs/types";
import { RESULTS_RECORDS_JOB, runResultsRecords } from "@/features/promo-model/results-records";

/**
 * Promo Model: a promo record for every creative code with same-list results (promo_pulls) and no record yet, in the
 * organization and brand its Reporting sales rows (affiliate and item code) or else its pub-code prefix map to (else the
 * console workspace). No copy, no scoring, no LLM; the promo
 * shows "Copy needed". Idempotent, under an advisory lock. Manual only, with a dry run: the MCP run_job tool with
 * dryRun true (or Usage → Jobs → Run now for the real run). The schedule slot is a no-op.
 */
export const promoModelResultsRecords = defineJob({
  name: RESULTS_RECORDS_JOB,
  description: "Promo Model: create a promo record (no copy yet) for every creative code with results and no record, in its organization and brand; no scoring, no LLM (manual only, dry run supported, idempotent).",
  schedule: "0 0 1 1 *",
  acceptsDryRun: true,
  timeoutMs: 30 * 60_000,
  async run(ctx) {
    if (ctx.trigger !== "manual") return { idle: "manual only" };
    const dryRun = ctx.dryRun === true;
    const r = await runResultsRecords({ dryRun });
    if (r.busy) {
      ctx.log("Another run holds the lock; nothing done.");
      return { busy: true };
    }
    const orgs = Object.entries(r.byOrganization).map(([name, n]) => `${name} ${n}`).join(", ") || "none";
    ctx.log(
      `${dryRun ? "Dry run (nothing written): would create" : "Created"} ${r.created} promos from ${r.codes} codes with results ` +
        `(organizations: ${orgs}; console: ${r.toConsole.external} external, ${r.toConsole.affiliate} affiliate, ${r.toConsole.internal} internal unmapped; ` +
        `placed by sales rows ${r.byRule.sales}, by pub-code prefix ${r.byRule.prefix}, by neither ${r.byRule.none}; ${r.flagged} same-title flags); ` +
        `skipped ${r.hasRecord} with a record (${r.followedMerges} through a merge), ${r.skippedMerged} merged or deleted, ${r.skippedCodeElsewhere} code on another promo, ${r.skippedNotCreative} not a creative code; ${r.errors} errors.`,
    );
    const { promoIds, ...counts } = r;
    return { ...counts, promoIds: promoIds.length };
  },
});
