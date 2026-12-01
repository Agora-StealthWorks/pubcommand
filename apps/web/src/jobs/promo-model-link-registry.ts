import { defineJob } from "@/lib/jobs/types";
import { runLinkRegistry } from "@/features/promo-model/registry-links";

/**
 * Promo Model: link every live promo to the Publications registry (publisher, publication, gurus) from its legacy
 * text, where the links are empty. Never overwrites a link and never touches links a person set; what does not
 * resolve goes to Publications → Unlinked promo fields. Idempotent. Runs nightly, after each Promo Model backfill,
 * and from Usage → Jobs → Run now; a single promo is linked right after its review finishes.
 */
export const promoModelLinkRegistry = defineJob({
  name: "promo-model.link-registry",
  description: "Promo Model: link promos to the Publications registry (publisher, publication, gurus) and list what does not match for review (idempotent).",
  schedule: "17 4 * * *",
  timeoutMs: 30 * 60_000,
  async run(ctx) {
    const result = await runLinkRegistry();
    ctx.log(`Linked ${result.publishersLinked} publishers, ${result.publicationsLinked} publications, ${result.gurusLinked} gurus on ${result.promos} promos; ${result.reviewsOpened} new review rows; ${result.typesChanged} types changed; ${result.skippedStaff} set by staff.`);
    return result;
  },
});
