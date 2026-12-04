import { parseAnalysis } from "../../../../../modules/promo-studio/parse";
import { promoMasterNotes } from "../../../../../modules/promo-studio/master-brain";
import { brainNoteV2, intelNote, isStoredV2, sourceCopyNote, type StoredAnalysisV2 } from "../../../../../modules/promo-studio/stored";

/**
 * The Brain notes one analysed promo teaches its brand's Brain: the review (`promo:<id>`), the facts the promo states
 * (`promo-intel:<id>`) and the promo's own copy (`promo-copy:<id>`). The analyzer (server.ts teachAnalysis) and the
 * no-AI re-teach (reteach.ts) both build them here, so a re-teach writes exactly what a fresh analysis would.
 *
 * A draft promo (`lifecycle` 'draft', a promo project's promo before launch) teaches nothing: both return [] for it,
 * a backstop behind the draft filter on every promo read (draft-filter.test.ts).
 *
 * Pure: no database, no AI.
 */

export type PromoNote = { sourceRef: string; title: string; body: string; folder: string };

export type PromoNoteMeta = {
  publisher?: string | null;
  gurus?: readonly string[];
  product?: string | null;
  promoCode?: string | null;
  /** The promo's Publications registry ids (`registry:<type>:<id>`), when it is linked. */
  registry?: string | null;
  analyzedAt: Date;
};

/** Notes for a version 2 (sectioned) analysis: review, facts (when the review found any) and copy (when it has text). */
export function analysisNotes(input: {
  promo: { id: string; title: string; sourceText: string; lifecycle?: string | null };
  brandName: string;
  stored: StoredAnalysisV2;
  fk: { ease: number; grade: number } | null;
  meta: PromoNoteMeta;
  score: number | null;
}): PromoNote[] {
  const { promo, meta } = input;
  if (promo.lifecycle === "draft") return [];
  const out: PromoNote[] = [];
  const review = brainNoteV2({ title: promo.title, brandName: input.brandName, stored: input.stored, fk: input.fk, meta });
  out.push({ sourceRef: `promo:${promo.id}`, title: review.title, body: review.body, folder: "Promo reviews" });
  const intel = parseAnalysis(input.stored.sections).intel;
  const facts = intelNote({ title: promo.title, intel, score: input.score, analyzedAt: meta.analyzedAt });
  if (facts) out.push({ sourceRef: `promo-intel:${promo.id}`, title: facts.title, body: facts.body, folder: "Promo facts" });
  const copy = sourceCopyNote({
    title: promo.title,
    text: promo.sourceText,
    meta: [
      meta.publisher ? `Publisher: ${meta.publisher}` : "",
      meta.gurus?.length ? `Editor: ${meta.gurus.join(", ")}` : "",
      meta.promoCode ? `Promo code: ${meta.promoCode}` : "",
      meta.registry ? `Publications registry: ${meta.registry}` : "",
      input.score != null ? `Analyzer score: ${input.score.toFixed(1)}/10` : "",
    ].filter(Boolean),
  });
  if (copy) out.push({ sourceRef: `promo-copy:${promo.id}`, title: copy.title, body: copy.body, folder: "Promo copy" });
  return out;
}

/**
 * Notes for any saved analysis: version 2 as the analyzer writes them; an old version 1 (JSON) analysis as the Master
 * Brain sync writes them (review from its digest, and copy). Same sourceRefs either way.
 */
export function storedAnalysisNotes(input: {
  promo: { id: string; title: string; sourceText: string; promoCode: string | null; effectivenessScore: number | null; lifecycle?: string | null };
  brandName: string;
  analysis: { result: unknown; createdAt: Date; score: number | null };
  links: { publisher: string | null; gurus: readonly string[]; product: string | null; registry: string | null };
  fk: { ease: number; grade: number } | null;
}): PromoNote[] {
  const { promo, analysis, links } = input;
  if (promo.lifecycle === "draft") return [];
  if (isStoredV2(analysis.result)) {
    return analysisNotes({
      promo,
      brandName: input.brandName,
      stored: analysis.result,
      fk: input.fk,
      meta: { ...links, promoCode: promo.promoCode, analyzedAt: analysis.createdAt },
      score: analysis.score,
    });
  }
  return promoMasterNotes({
    promo: { ...promo, publisher: links.publisher, gurus: links.gurus, product: links.product },
    brandName: input.brandName,
    analysis,
    links,
  });
}
