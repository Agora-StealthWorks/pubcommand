import { platformTx } from "@pubcommand/db";
import { clearRegistryCache, refreshPromoTypes } from "../promo-model/registry-links";
import { scheduleRecordNotes } from "../publications/brain-notes";

/**
 * After a type's grading changed: re-resolve the Promo Model group of every promo linked to a publication of that type
 * (a Pro promo loses its front-end / back-end bucket, and gets it back if the type is graded with one again). Each
 * changed promo is audited on its organization (promo.bucket_set, registry-links refreshPromoTypes). Returns how many changed.
 */
export async function regradePromosOfType(key: string, actorId: string | null): Promise<number> {
  clearRegistryCache();
  const pubIds = (await platformTx((tx) => tx.ispyPublication.findMany({ where: { funnel: key, deletedAt: null }, select: { id: true } }))).map((p) => p.id);
  if (!pubIds.length) return 0;
  // draft-promos: registry upkeep: a draft promo's links must follow the registry change too
  const promoIds = (await platformTx((tx) => tx.promo.findMany({ where: { publicationRefId: { in: pubIds } }, select: { id: true } }))).map((p) => p.id);
  let changed = 0;
  for (let i = 0; i < promoIds.length; i += 200) {
    const page = promoIds.slice(i, i + 200);
    changed += await platformTx((tx) => refreshPromoTypes(tx, page, actorId));
  }
  return changed;
}

/**
 * A renamed or regraded type: the Brain notes of its publications are rebuilt (they name the type), and on a rename
 * also the notes of their publishers and brands (which list their publications with the type).
 */
export async function reteachPublicationsOfType(key: string, options: { renamed?: boolean } = {}): Promise<void> {
  const pubs = await platformTx((tx) => tx.ispyPublication.findMany({ where: { funnel: key, deletedAt: null }, select: { id: true, publisherId: true, brandId: true } }));
  for (const p of pubs) scheduleRecordNotes("ispy_publication", p.id);
  if (!options.renamed) return;
  for (const id of new Set(pubs.map((p) => p.publisherId).filter((x): x is string => Boolean(x)))) scheduleRecordNotes("ispy_publisher", id);
  for (const id of new Set(pubs.map((p) => p.brandId).filter((x): x is string => Boolean(x)))) scheduleRecordNotes("ispy_brand", id);
}
