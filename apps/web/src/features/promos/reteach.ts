import { after } from "next/server";
import { NOT_DRAFT_PROMO, appendOrgAudit, platformTx } from "@pubcommand/db";
import { readability } from "../../../../../modules/promo-studio/analysis";
import { analysisDigest } from "../../../../../modules/promo-studio/stored";
import { teachBrain } from "../brain/teach";
import { BRAIN_META_SELECT, loadRegistryIndex, loadUnlinkedTexts, orgRegistry, promoBrainMetaOf } from "../promo-model/registry-links";
import { currentByPromo } from "./current";
import { storedAnalysisNotes, type PromoNote } from "./analysis-notes";

/**
 * Re-teach promo Brain notes without the AI.
 *
 * A promo's Brain notes (review `promo:<id>`, facts `promo-intel:<id>`, copy `promo-copy:<id>`) carry its publisher,
 * publication and gurus from its Publications registry links. The analyzer writes them after each review; this rebuilds
 * them from the promo's stored current analysis and its links as they are now, so a link change or a renamed registry
 * record reaches the Brain without re-analysing. It never calls the AI.
 *
 * - Same builder, sourceRefs and folders as the analyzer (analysis-notes.ts): an existing note is updated in place,
 *   never duplicated. A note whose text would not change is not written.
 * - A note a person edited or deleted in the Brain (updated_by_id set, or deleted) is kept as it is ("kept").
 *   Its Master Brain copy follows the brand note through teachBrain → learnUp, which also keeps staff-edited notes.
 * - Promos without a stored analysis are skipped. Deleted and merged promos are never touched. OxfordHub imports and
 *   console copies only get the notes they already have refreshed (their Master Brain notes came from elsewhere).
 * - Dry run: the same counts, nothing written.
 */

export type ReteachTarget = { promoIds: readonly string[] } | { all: true };

export type ReteachCounts = {
  dryRun: boolean;
  /** Live promos looked at. */
  promos: number;
  /** Promos with no stored analysis (nothing to re-teach). */
  skippedNoAnalysis: number;
  /** Notes written (or, in a dry run, that would be written): new or different text. */
  changed: number;
  /** Notes already matching the stored analysis and current links. */
  unchanged: number;
  /** Notes a person edited or deleted in the Brain: left alone. */
  kept: number;
  /** Notes of OxfordHub imports and console copies that the brand Brain never had: not created here. */
  notTaught: number;
  /** Promos whose re-teach threw (logged; the rest continue). */
  failed: number;
};

export const emptyReteachCounts = (dryRun = false): ReteachCounts => ({ dryRun, promos: 0, skippedNoAnalysis: 0, changed: 0, unchanged: 0, kept: 0, notTaught: 0, failed: 0 });

/** Promos per page: each page reads the promos' analyses (large JSON), so it stays small. */
export const RETEACH_BATCH = 25;

type ExistingNote = { sourceRef: string | null; title: string; body: string; folder: string | null; deletedAt: Date | null; updatedById: string | null };

/** What to do with one built note, given the brand note already there (pure). */
export function reteachAction(existing: ExistingNote | undefined, note: PromoNote, options: { createMissing?: boolean } = {}): "write" | "unchanged" | "kept" | "absent" {
  if (!existing) return options.createMissing === false ? "absent" : "write";
  // A person edited it (or deleted it) in the Brain: a bulk refresh never overwrites or brings it back.
  if (existing.updatedById || existing.deletedAt) return "kept";
  if (existing.title === note.title && existing.body === note.body && (existing.folder ?? null) === note.folder) return "unchanged";
  return "write";
}

const PROMO_SELECT = {
  id: true,
  // The analysis-notes safety net (a draft teaches nothing) reads it.
  lifecycle: true,
  organizationId: true,
  brandId: true,
  title: true,
  sourceText: true,
  promoCode: true,
  effectivenessScore: true,
  source: true,
  copiedFromId: true,
  ...BRAIN_META_SELECT,
} as const;

/**
 * Rebuild the Brain notes of these promos (or of every live promo, in pages) from their stored analysis and current
 * registry links. Idempotent: a second run changes nothing. Never throws for one promo; returns counts.
 */
export async function reteachPromoNotes(target: ReteachTarget, options: { dryRun?: boolean; actorId?: string | null; batchSize?: number } = {}): Promise<ReteachCounts> {
  const dryRun = options.dryRun === true;
  const counts = emptyReteachCounts(dryRun);
  const only = "promoIds" in target ? [...new Set(target.promoIds.filter(Boolean))] : null;
  if (only && !only.length) return counts;
  const batch = Math.max(1, options.batchSize ?? RETEACH_BATCH);
  const index = await loadRegistryIndex({ fresh: true });
  let cursor: string | null = null;
  for (;;) {
    const page = await platformTx((tx) =>
      tx.promo.findMany({
        // Analysed promos of live organizations only.
        where: { ...NOT_DRAFT_PROMO, deletedAt: null, mergedIntoId: null, organization: { deletedAt: null }, analyses: { some: {} }, id: { ...(cursor ? { gt: cursor } : {}), ...(only ? { in: only } : {}) } },
        orderBy: { id: "asc" },
        take: batch,
        select: PROMO_SELECT,
      }),
    );
    if (!page.length) break;
    const ids = page.map((p) => p.id);
    const [analyses, brands, unlinked, existingRows] = await Promise.all([
      platformTx((tx) =>
        tx.promoAnalysis.findMany({ where: { promoId: { in: ids } }, orderBy: [{ promoId: "asc" }, { version: "desc" }], select: { promoId: true, result: true, score: true, createdAt: true } }),
      ),
      platformTx((tx) => tx.brand.findMany({ where: { id: { in: [...new Set(page.map((p) => p.brandId))] } }, select: { id: true, name: true } })),
      loadUnlinkedTexts(ids),
      platformTx((tx) =>
        tx.knowledgePage.findMany({
          where: { sourceRef: { in: ids.flatMap((id) => [`promo:${id}`, `promo-intel:${id}`, `promo-copy:${id}`]) } },
          select: { organizationId: true, sourceRef: true, title: true, body: true, folder: true, deletedAt: true, updatedById: true },
        }),
      ),
    ]);
    const current = currentByPromo(analyses);
    const brandName = new Map(brands.map((b) => [b.id, b.name]));
    const existing = new Map(existingRows.map((row) => [`${row.organizationId}:${row.sourceRef}`, row]));
    for (const promo of page) {
      counts.promos++;
      const analysis = current.get(promo.id);
      if (!analysis) {
        counts.skippedNoAnalysis++;
        continue;
      }
      try {
        const name = brandName.get(promo.brandId) ?? "Unknown brand";
        // OxfordHub imports have their Master Brain notes from the vault import, and console copies share the
        // original's notes: for those only notes that already exist are refreshed (never a second copy).
        const createMissing = !promo.copiedFromId && !promo.source?.startsWith("oxfordhub");
        // The analyzer's fallback for a kind with no link: the text the review detected.
        const detected = analysisDigest(analysis.result, name)?.detected;
        const links = promoBrainMetaOf(orgRegistry(index, promo.organizationId), promo, {
          publisher: detected?.publisher ?? null,
          gurus: detected?.gurus ?? [],
          product: detected?.product ?? null,
          unlinked: unlinked.get(promo.id),
        });
        const notes = storedAnalysisNotes({
          promo,
          brandName: name,
          analysis,
          links,
          fk: promo.sourceText ? readability(promo.sourceText) : null,
        });
        for (const note of notes) {
          const action = reteachAction(existing.get(`${promo.organizationId}:${note.sourceRef}`), note, { createMissing });
          if (action === "absent") counts.notTaught++;
          else if (action === "kept") counts.kept++;
          else if (action === "unchanged") counts.unchanged++;
          else {
            counts.changed++;
            if (dryRun) continue;
            await teachBrain({ organizationId: promo.organizationId, brandId: promo.brandId, source: "promo-analyzer", actorId: options.actorId ?? null, onlyIfUnedited: true, ...note });
            await appendOrgAudit(promo.organizationId, {
              actorId: options.actorId ?? null,
              action: "brain.promo_note_retaught",
              targetType: "knowledge_page",
              targetId: note.sourceRef,
              metadata: { promoId: promo.id, via: "promo-model.reteach-notes" },
            });
          }
        }
      } catch (error) {
        counts.failed++;
        console.error("[promos] re-teach failed", promo.id, error);
      }
    }
    cursor = page[page.length - 1]!.id;
    if (page.length < batch) break;
  }
  return counts;
}

/**
 * Re-teach these promos' notes after their registry links changed: after the response inside a request (next/server
 * `after()`), else right away in the background (jobs, scripts). Never throws and never fails the caller. Call it once
 * the link change is committed (outside the transaction that made it).
 */
export function reteachAfterLinkChange(promoIds: readonly (string | null | undefined)[], actorId: string | null = null): void {
  const ids = [...new Set(promoIds.filter((id): id is string => Boolean(id)))];
  if (!ids.length) return;
  const run = () =>
    reteachPromoNotes({ promoIds: ids }, { actorId })
      .then(() => undefined)
      .catch((error: unknown) => console.error("[promos] re-teach after link change failed", error));
  try {
    after(run);
  } catch {
    // Outside a request: run in the background now.
    void run();
  }
}
