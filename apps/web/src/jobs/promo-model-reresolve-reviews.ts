import { defineJob } from "@/lib/jobs/types";
import { RECHECK_JOB, recheckOpenReviews } from "@/features/promo-model/registry-links";

/**
 * Promo Model: re-check every open row of Publications → Unlinked promo fields against the registry as it is now. Text
 * that now names one record (a brand name such as "Money and Markets", an old name of a merged or folded publisher, a
 * record added since) links the promo where that link is empty and closes the row. Links a person set are never
 * touched. The nightly promo-model.link-registry run does this at its end; this job runs it on its own. Dry run: the
 * counts and examples, nothing written.
 */
export const promoModelReresolveReviews = defineJob({
  name: RECHECK_JOB,
  description:
    "Promo Model: re-check the open Unlinked promo fields (brand names, old publisher names, records added since) and link what now matches one record. Never touches links set by staff. Dry run supported.",
  // Manual only (Usage → Jobs → Run now, MCP run_job, the page's Re-check all): the schedule slot is a no-op, the
  // nightly link job runs the re-check itself.
  schedule: "0 0 1 1 *",
  acceptsDryRun: true,
  timeoutMs: 30 * 60_000,
  async run(ctx) {
    if (ctx.trigger !== "manual") return { idle: "manual only" };
    const dryRun = ctx.dryRun === true;
    const r = await recheckOpenReviews({ dryRun, via: ctx.trigger === "manual" ? "run_now" : "job" });
    ctx.log(
      `${dryRun ? "Dry run (nothing written): " : ""}${r.reviews} open rows checked; ${r.resolved} ${dryRun ? "would close" : "closed"} on ${r.promosLinked} promos ` +
        `(${r.publishersLinked} publishers, ${r.publicationsLinked} publications, ${r.gurusLinked} gurus); ${r.skippedStaff} left for staff (links set by staff), ${r.conflicts} conflicts.`,
    );
    for (const e of r.examples.slice(0, 10)) ctx.log(`${e.entityType}: “${e.text}” → ${e.record}`);
    return r;
  },
});
