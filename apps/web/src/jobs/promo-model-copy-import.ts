import { defineJob } from "@/lib/jobs/types";
import { COPY_IMPORT_JOB, runCopyImport } from "@/features/promo-model/copy-import";

/**
 * Promo Model: load the bundled plain-text promo copy (artifacts/copy-import.json.gz) onto promos with measured results.
 * Adds a version to a promo that has no copy, creates a promo only for a code with a promo_pulls row (in the
 * organization its Reporting sales rows or pub-code prefix map to, else the console workspace), never
 * overwrites different copy, never scores and makes no LLM call. Idempotent. Manual only, with a dry run: the MCP
 * run_job tool with dryRun true (or Usage → Jobs → Run now for the real run). The schedule slot is a no-op.
 */
export const promoModelCopyImport = defineJob({
  name: COPY_IMPORT_JOB,
  description: "Promo Model: import the bundled promo copy (today the 158 testbed scripts) onto promos with results; no scoring, no LLM (manual only, dry run supported, idempotent, one run at a time).",
  schedule: "0 0 1 1 *",
  acceptsDryRun: true,
  timeoutMs: 30 * 60_000,
  async run(ctx) {
    if (ctx.trigger !== "manual") return { idle: "manual only" };
    const dryRun = ctx.dryRun === true;
    const r = await runCopyImport({ dryRun });
    const orgs = Object.entries(r.byOrganization).map(([name, n]) => `${name} ${n}`).join(", ") || "none";
    ctx.log(
      `${dryRun ? "Dry run (nothing written): would add" : "Added"} ${r.versionsAdded} versions and ${r.promosCreated} promos (${r.flagsOpened} duplicate flags) from ${r.entries} codes; ` +
        `new promos: organizations ${orgs}; console ${r.toConsole.external} external, ${r.toConsole.affiliate} affiliate, ${r.toConsole.internal} internal unmapped; ` +
        `placed by sales rows ${r.byRule.sales}, by pub-code prefix ${r.byRule.prefix}, by neither ${r.byRule.none}; ` +
        `${r.matched} matched (${r.followedMerges} through a merge); skipped ${r.skippedSameText} same text, ${r.skippedDifferentText} different text, ${r.skippedNoPull} no pull, ` +
        `${r.skippedMerged} merged or deleted, ${r.skippedAmbiguous} ambiguous, ${r.skippedCodeElsewhere} code on another promo, ${r.skippedDraftCode} code on a draft promo, ${r.skippedDuplicateText} duplicate text; ${r.errors} errors.`,
    );
    const { versionIds, promoIds, ...counts } = r;
    return { ...counts, versionIds: versionIds.length, promoIds: promoIds.length };
  },
});
