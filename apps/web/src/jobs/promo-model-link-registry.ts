import { defineJob } from "@/lib/jobs/types";
import { recheckOpenReviews, runLinkRegistry } from "@/features/promo-model/registry-links";

/**
 * Promo Model: link every live promo to the Publications registry (publisher, publication, gurus) from its legacy
 * text, where the links are empty. Never overwrites a link and never touches links a person set; what does not
 * resolve goes to Publications → Unlinked promo fields. Idempotent. Runs nightly, after each Promo Model backfill,
 * and from Usage → Jobs → Run now; a single promo is linked right after its review finishes. At its end it re-checks
 * the open review rows against the registry as it is now (brand names, old names of merged publishers): the
 * promo-model.reresolve-reviews job's work.
 */
export const promoModelLinkRegistry = defineJob({
  name: "promo-model.link-registry",
  description: "Promo Model: link promos to the Publications registry (publisher, publication, gurus) and list what does not match for review (idempotent).",
  schedule: "17 4 * * *",
  timeoutMs: 30 * 60_000,
  async run(ctx) {
    const result = await runLinkRegistry();
    ctx.log(`Linked ${result.publishersLinked} publishers, ${result.publicationsLinked} publications, ${result.gurusLinked} gurus on ${result.promos} promos; ${result.reviewsOpened} new review rows; ${result.typesChanged} types changed; ${result.skippedStaff} set by staff.`);
    // The re-check never fails the linking run (its result is kept either way).
    const recheck = await recheckOpenReviews({ via: "link_job" }).catch((error: unknown) => {
      console.error("[promo-model] review re-check failed", error);
      ctx.log(`Re-check failed: ${error instanceof Error ? error.message.slice(0, 200) : "unknown error"}.`);
      return null;
    });
    if (!recheck) return result;
    ctx.log(`Re-checked ${recheck.reviews} open review rows: ${recheck.resolved} now resolve and closed (${recheck.promosLinked} promos linked); ${recheck.conflicts} conflicts left for staff.`);
    return { ...result, recheck: { reviews: recheck.reviews, resolved: recheck.resolved, promosLinked: recheck.promosLinked, conflicts: recheck.conflicts } };
  },
});
