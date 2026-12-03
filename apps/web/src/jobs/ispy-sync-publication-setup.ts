import { defineJob } from "@/lib/jobs/types";
import { reconcilePublicationSetup } from "@/features/ispy/setup-sync";
import { syncRegistryBrandsToOrganizations } from "@/features/publications/org-brand";
import { brandDrift, unifyBrandIds } from "@/features/publications/one-brand";
import { ispyDb } from "@/features/ispy/db";

/**
 * Publication Setup ↔ the Publications registry: registry publications of an organization's publisher made in the last
 * 14 days with no Publication Setup record get one (so they reach the organization's wiki and VidRipper); every linked pair fills what is missing (a registry publication with
 * no pub code takes the record's code; one with no type takes its record's old Tier when that names a type), names that differ are listed and never
 * overwritten, editors are linked to the registry gurus they name (never a new guru), and every editor guru of an organization's publisher (never
 * a contributor-only one) becomes a Publication Setup editor there (never removed). Idempotent. Runs nightly,
 * before the promo link job, and from Usage → Jobs → Run now.
 */
export const ispySyncPublicationSetup = defineJob({
  name: "ispy.sync-publication-setup",
  description: "Publication Setup ↔ Publications registry: make registry brands of an organization's publisher that organization's brands, give new registry publications of an organization's publisher their Publication Setup record, fill missing pub codes on linked publications and missing types from old Tiers, list name differences, link editors to registry gurus and make every editor guru of an organization's publisher a Publication Setup editor there, never contributor-only gurus (idempotent).",
  schedule: "53 3 * * *",
  timeoutMs: 20 * 60_000,
  async run(ctx) {
    // First: registry brands of an organization's publisher become that organization's brands (Publication Setup
    // records below are made under them).
    const brands = await syncRegistryBrandsToOrganizations(null);
    ctx.log(`Registry brands → organizations: ${brands.created} organization brands made, ${brands.linked} linked to an existing one, ${brands.skipped.length} left alone.`);
    for (const k of brands.skipped) ctx.log(`Brand left alone: "${k.name}" (${k.id}): ${k.reason}.`);
    // One brand record: every linked pair shares one id; names that drifted are listed.
    const unified = await ispyDb((tx) => unifyBrandIds(tx, null), { timeout: 120_000 });
    ctx.log(`One brand record: ${unified.length} registry brands took their organization brand's id.`);
    const drift = await brandDrift();
    for (const d of drift) ctx.log(`Brand differs: ${d.problem} (registry ${d.registryId}, organization brand ${d.brandId}).`);
    const result = await reconcilePublicationSetup();
    ctx.log(`${result.setupRecordsCreated} Publication Setup records made, ${result.setupRecordsLinked} linked and ${result.setupRecordsSkipped} skipped for new registry publications.`);
    for (const k of result.skips) ctx.log(`Skipped Publication Setup record (${k.kind}): "${k.name}" (${k.ispyPublicationId}).`);
    ctx.log(`${result.pairs} linked publications: ${result.registryCodesFilled} registry codes and ${result.typesFilled} types filled from old Tiers, ${result.issuesRepointed} issues re-pointed; ${result.nameMismatches} name differences, ${result.codeMismatches} code differences, ${result.codeClashes} code clashes left alone. ${result.editorsLinked} of ${result.editors} editors newly linked to gurus; ${result.guruPublicationsAdded} guru ↔ publication links added. Registry editor gurus → Publication Setup: ${result.setupEditorGurus} editor gurus, ${result.setupEditorsCreated} editors made, ${result.setupEditorsMatched} matched by name, ${result.setupEditorLinks} editor links made, ${result.setupEditorGurusSkipped} left for staff (archived or duplicate editor), ${result.setupContributorGurusSkipped} contributor-only gurus skipped.`);
    for (const n of result.names) ctx.log(`Name differs: Publication Setup "${n.calendarName}" vs Publications "${n.registryName}" (${n.calendarPublicationId}).`);
    return { ...result, brands: { created: brands.created, linked: brands.linked, skipped: brands.skipped.length, unified: unified.length, drift: drift.length } };
  },
});
