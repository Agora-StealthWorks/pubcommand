import { defineJob } from "@/lib/jobs/types";
import { runScoreUnscored, SCORE_UNSCORED_JOB } from "@/features/promo-model/score-unscored";

/**
 * Promo Model: score every live promo with copy and no prediction, as a backtest, through the Score now pipeline
 * (features/promo-model/score-unscored.ts). A manual run (Usage → Jobs → Run now, or MCP run_job) arms a run and scores
 * the first batch; each scheduled slot scores the next batch while a run is armed and does nothing otherwise. Stops when
 * none are left or at the run's spend cap (platform setting `promo_model.score_unscored`, default $150). Dry run: how
 * many would be scored, by organization, and the cost estimate; writes nothing.
 */
export const promoModelScoreUnscored = defineJob({
  name: SCORE_UNSCORED_JOB,
  description:
    "Promo Model: score every promo that has copy and no prediction (backtest, production model, never a re-score), in batches until none are left or the run's spend cap is reached. A manual run arms it; scheduled slots continue it. Dry run supported.",
  schedule: "*/10 * * * *",
  acceptsDryRun: true,
  timeoutMs: 40 * 60_000,
  async run(ctx) {
    const dryRun = ctx.dryRun === true;
    const r = await runScoreUnscored({ dryRun, trigger: ctx.trigger });
    if ("dryRun" in r) {
      const orgs = Object.entries(r.byOrganization).map(([name, n]) => `${name} ${n}`).join(", ") || "none";
      ctx.log(
        `Dry run (nothing written): would score ${r.wouldScore} promos (${orgs}) as backtests with model ${r.modelVersion}. ` +
          `Estimated $${r.estimate.totalUsd.toFixed(2)} ($${r.estimate.perPromoUsd.toFixed(2)} a promo, from ${r.estimate.method === "recent_scorings" ? `the average of ${r.estimate.recentSamples} recent scorings` : "the copy's request sizes"}; ` +
          `request-size estimate $${r.estimate.requestSizeTotalUsd.toFixed(2)}). Cap $${r.capUsd} a run (about ${r.withinCap} promos), ${r.batchSize} a batch.`,
      );
      return r;
    }
    if ("idle" in r) return r;
    if ("busy" in r) {
      ctx.log("Another server is scoring a batch of this run; nothing done.");
      return r;
    }
    ctx.log(
      `Batch ${r.batches}: scored ${r.batch.scored}, failed ${r.batch.failed}, skipped ${r.batch.skipped}, $${r.batch.costUsd.toFixed(2)}. ` +
        `Run: scored ${r.scored}, failed ${r.failed}, skipped ${r.skipped}, remaining ${r.remaining}, $${r.costUsd.toFixed(2)} of $${r.capUsd}; ${r.status}.`,
    );
    return r;
  },
});
