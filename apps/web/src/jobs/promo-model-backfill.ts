import { defineJob } from "@/lib/jobs/types";
import { runPromoModelBackfill } from "@/features/promo-model/backfill";
import { runLinkRegistry } from "@/features/promo-model/registry-links";

/**
 * Promo Model: fill the universal promo record from what already exists (codes, buckets, mail months, primary
 * versions, the 158 training readings, model version v1). Additive and idempotent; a second run creates nothing.
 * Manual only: Console → Promo model → Fill promo record, or Usage → Jobs → Run now. The schedule slot is a no-op.
 */
export const promoModelBackfill = defineJob({
  name: "promo-model.backfill",
  description: "Promo Model: fill promo codes, versions, buckets, mail months and the training readings from existing data (manual only, idempotent).",
  schedule: "0 0 1 1 *",
  timeoutMs: 30 * 60_000,
  async run(ctx) {
    if (ctx.trigger !== "manual") return { idle: "manual only" };
    const result = await runPromoModelBackfill();
    ctx.log(`Backfill: ${result.versionsCreated} versions, ${result.creativeCodes} creative + ${result.aliasCodes + result.aliasCodesFromPerformance} alias codes, ${result.bucketsSet} buckets, ${result.mailMonthsSet} mail months, ${result.trainingReadingsCreated} training readings; ${result.copiesSkipped} console copies skipped.`);
    // New codes and versions can resolve more registry links: link right after (idempotent).
    const links = await runLinkRegistry();
    ctx.log(`Registry links: ${links.publishersLinked} publishers, ${links.publicationsLinked} publications, ${links.gurusLinked} gurus; ${links.reviewsOpened} new review rows.`);
    return { ...result, registryLinks: links };
  },
});
