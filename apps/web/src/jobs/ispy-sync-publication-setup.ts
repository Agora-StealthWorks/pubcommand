import { defineJob } from "@/lib/jobs/types";
import { reconcilePublicationSetup } from "@/features/ispy/setup-sync";

/**
 * Publication Setup ↔ the Publications registry: every linked pair fills what is missing (a registry publication with
 * no pub code takes the record's code; an empty tier takes the funnel), names that differ are listed and never
 * overwritten, and editors are linked to the registry gurus they name (never a new guru). Idempotent. Runs nightly,
 * before the promo link job, and from Usage → Jobs → Run now.
 */
export const ispySyncPublicationSetup = defineJob({
  name: "ispy.sync-publication-setup",
  description: "Publication Setup ↔ Publications registry: fill missing pub codes and tiers on linked publications, list name differences, link editors to registry gurus (idempotent).",
  schedule: "53 3 * * *",
  timeoutMs: 20 * 60_000,
  async run(ctx) {
    const result = await reconcilePublicationSetup();
    ctx.log(`${result.pairs} linked publications: ${result.registryCodesFilled} registry codes and ${result.tiersFilled} tiers filled, ${result.issuesRepointed} issues re-pointed; ${result.nameMismatches} name differences, ${result.codeMismatches} code differences, ${result.codeClashes} code clashes left alone. ${result.editorsLinked} of ${result.editors} editors newly linked to gurus; ${result.guruPublicationsAdded} guru ↔ publication links added.`);
    for (const n of result.names) ctx.log(`Name differs: Publication Setup "${n.calendarName}" vs Publications "${n.registryName}" (${n.calendarPublicationId}).`);
    return result;
  },
});
