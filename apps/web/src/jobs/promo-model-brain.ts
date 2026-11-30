import { appendPlatformAudit } from "@pubcommand/db";
import { defineJob } from "@/lib/jobs/types";
import { runPromoModelBrain } from "@/features/promo-model/run-brain";

/**
 * Promo Model: write the Master Brain notes (folder "Promo model"): the model card, one note per rule with its live
 * evidence, the corrections of record and the monthly tracking report. Monthly on the 1st (reporting on the month
 * just ended), after the nightly pull; also from Console → Promo model → Update Brain notes, or Run now.
 */
export const promoModelBrain = defineJob({
  name: "promo-model.brain",
  description: "Promo Model: write the monthly tracking report, rule notes, model card and corrections into the Master Brain.",
  schedule: "47 6 1 * *",
  async run(ctx) {
    const result = await runPromoModelBrain();
    ctx.log(`Promo model notes for ${result.month}: ${result.created} created, ${result.updated} updated, ${result.unchanged} unchanged, ${result.kept} kept (staff edited); ${result.measured} measured, ${result.alarms} alarms.`);
    // Counts only (no results or sales figures).
    await appendPlatformAudit({
      action: "promo_model.brain_notes_updated",
      targetType: "main_brain_note",
      targetId: result.modelCardId,
      metadata: { scheduled: true, month: result.month, created: result.created, updated: result.updated, unchanged: result.unchanged, kept: result.kept, measured: result.measured, alarms: result.alarms },
    });
    return result;
  },
});
