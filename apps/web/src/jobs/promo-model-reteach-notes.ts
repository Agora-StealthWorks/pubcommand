import { appendPlatformAudit } from "@pubcommand/db";
import { defineJob } from "@/lib/jobs/types";
import { reteachPromoNotes } from "@/features/promos/reteach";

export const RETEACH_NOTES_JOB = "promo-model.reteach-notes";

/**
 * Promo Model: rebuild every analysed promo's Brain notes (review, facts, copy) from its stored analysis and its current
 * Publications registry links (features/promos/reteach.ts). No AI. Pages of 25 promos; a note whose text would not
 * change is not written, and notes a person edited are kept, so a second run writes nothing. Runs weekly as a cheap
 * catch-up; a promo whose links change is re-taught right away. Dry run: the counts, nothing written.
 */
export const promoModelReteachNotes = defineJob({
  name: RETEACH_NOTES_JOB,
  description:
    "Promo Model: refresh every analysed promo's Brain notes from its stored analysis and current Publications links (publisher, publication, gurus). No AI; unchanged and staff-edited notes are left alone. Dry run supported.",
  schedule: "41 3 * * 0",
  acceptsDryRun: true,
  timeoutMs: 40 * 60_000,
  async run(ctx) {
    const dryRun = ctx.dryRun === true;
    const r = await reteachPromoNotes({ all: true }, { dryRun });
    ctx.log(
      `${dryRun ? "Dry run (nothing written): " : ""}${r.promos} promos, ${r.skippedNoAnalysis} without an analysis. ` +
        `Notes ${dryRun ? "that would change" : "changed"} ${r.changed}, unchanged ${r.unchanged}, kept (edited by staff) ${r.kept}, not taught ${r.notTaught}; ${r.failed} failed.`,
    );
    if (!dryRun) await appendPlatformAudit({ action: "promo_model.notes_retaught", targetType: "job", targetId: RETEACH_NOTES_JOB, metadata: r });
    return r;
  },
});
