import { defineJob } from "@/lib/jobs/types";
import { CALL_MARGIN_MS, runPlaygroundTick } from "@/features/promo-model/playground/run";

const TIMEOUT_MS = 14 * 60_000;

/**
 * Promo Model reader playground (console → Promo Model → Playground): works off queued runs. Each tick claims one run
 * and reads (paced for OpenRouter's rate limit, on the background key), saving after every reading. It stops starting
 * readings about 4 minutes before its 14-minute timeout, and no OpenRouter attempt runs past the timeout, so a tick
 * always ends before its 15-minute lease. When all readings are in it scores the run. Idle ticks do nothing.
 */
export const promoModelPlayground = defineJob({
  name: "promo-model.playground",
  description: "Promo Model playground: read the training promos with the chosen reader models and score the run (queued runs only).",
  schedule: "* * * * *",
  timeoutMs: TIMEOUT_MS,
  async run(ctx) {
    const hardDeadline = Date.now() + TIMEOUT_MS - 30_000;
    const outcome = await runPlaygroundTick({ deadline: hardDeadline - CALL_MARGIN_MS, hardDeadline });
    if (!outcome.experimentId) return { idle: "no queued runs" };
    const cost = Number((outcome.costUsd ?? 0).toFixed(4));
    ctx.log(`Run ${outcome.experimentId}: ${outcome.callsMade} readings this tick, status ${outcome.status ?? "lease lost"}, cost so far ${cost} USD.`);
    return { experimentId: outcome.experimentId, status: outcome.status ?? "lease lost", readings: outcome.callsMade, costUsd: cost };
  },
});
