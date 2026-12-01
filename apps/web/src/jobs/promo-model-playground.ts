import { defineJob } from "@/lib/jobs/types";
import { runPlaygroundTick } from "@/features/promo-model/playground/run";

/**
 * Promo Model reader playground (console → Promo Model → Playground): works off queued runs. Each tick claims one run,
 * reads for up to ten minutes (paced for OpenRouter's rate limit), saves progress and lets the next tick go on; when
 * all readings are in it scores the run. Idle ticks do nothing.
 */
export const promoModelPlayground = defineJob({
  name: "promo-model.playground",
  description: "Promo Model playground: read the training promos with the chosen reader models and score the run (queued runs only).",
  schedule: "* * * * *",
  timeoutMs: 14 * 60_000,
  async run(ctx) {
    const outcome = await runPlaygroundTick({ deadline: Date.now() + 10 * 60_000 });
    if (!outcome.experimentId) return { idle: "no queued runs" };
    const cost = Number((outcome.costUsd ?? 0).toFixed(4));
    ctx.log(`Run ${outcome.experimentId}: ${outcome.callsMade} readings this tick, status ${outcome.status}, cost so far ${cost} USD.`);
    return { experimentId: outcome.experimentId, status: outcome.status, readings: outcome.callsMade, costUsd: cost };
  },
});
