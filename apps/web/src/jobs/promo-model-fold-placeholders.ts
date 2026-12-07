import { defineJob } from "@/lib/jobs/types";
import { FOLD_PLACEHOLDERS_JOB, foldCodePlaceholders } from "@/features/promo-model/code-placeholders";

/**
 * Promo Model: fold each placeholder made from Reporting (no copy) into the real promo that later arrived with the same
 * creative code (a VidRipper capture, an email, an upload). Same organization or a console placeholder: folded (soft,
 * audited, old links still work); another organization: flagged for a person. Idempotent. Nightly; also runs for one
 * code whenever a promo's codes are saved.
 */
export const promoModelFoldPlaceholders = defineJob({
  name: FOLD_PLACEHOLDERS_JOB,
  description: "Promo Model: fold placeholder promos made from Reporting into the real promo with the same creative code (another organization's: flagged for a person).",
  schedule: "40 4 * * *",
  timeoutMs: 15 * 60_000,
  async run(ctx) {
    const r = await foldCodePlaceholders();
    ctx.log(`Checked ${r.checked} placeholders: folded ${r.folded}, flagged ${r.flagged} (another organization), ${r.ambiguous} left (code on several promos), ${r.errors.length} errors.`);
    if (r.errors.length) ctx.log(r.errors.slice(0, 20).join("\n"));
    return { checked: r.checked, folded: r.folded, flagged: r.flagged, ambiguous: r.ambiguous, errors: r.errors.length };
  },
});
