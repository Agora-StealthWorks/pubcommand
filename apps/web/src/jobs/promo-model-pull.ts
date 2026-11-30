import { appendPlatformAudit } from "@pubcommand/db";
import { defineJob } from "@/lib/jobs/types";
import { runPromoModelPull } from "@/features/promo-model/run-pull";

/**
 * Promo Model: the 30-day same-list pull per creative code, from Reporting's sales. Nightly, late in the evening
 * Eastern time, after the hourly daily-sheet reads have saved yesterday's sales.
 */
export const promoModelPull = defineJob({
  name: "promo-model.pull",
  description: "Promo Model: recompute each creative code's 30-day same-list pull from Reporting sales.",
  schedule: "13 23 * * *",
  timeoutMs: 15 * 60_000,
  async run(ctx) {
    const result = await runPromoModelPull();
    ctx.log(
      `Pull: ${result.current} codes (${result.frontEnd} front-end, ${result.backEnd} back-end) from ${result.pairs} code-list pairs through ${result.end ?? "no sales"}; ` +
        `${result.frozenNew} newly frozen, ${result.predictionsFilled} predictions filled, ${result.reruns} re-runs.` +
        (result.importing ? " Sales history is importing: nothing frozen." : "") +
        (result.reliability ? ` Reliability: front-end ${result.reliability.frontEnd?.toFixed(2) ?? "n/a"}, back-end ${result.reliability.backEnd?.toFixed(2) ?? "n/a"}.` : ""),
    );
    // Counts only (no sales figures).
    await appendPlatformAudit({
      action: "promo_model.pull",
      targetType: "promo_pull",
      metadata: { current: result.current, frozenNew: result.frozenNew, predictionsFilled: result.predictionsFilled, importing: result.importing },
    });
    return result;
  },
});
