import { NOT_DRAFT_PROMO } from "@pubcommand/db";
import type { Prisma } from "@pubcommand/db";

/**
 * Promos the Promo Model does not grade: their publication's type is its own group (Pro) or not graded, so the promo
 * record is stored with no bucket and bucket_source "publication" (registry-core resolvePromoType). Results and
 * predictions recorded before the publication became ungraded still carry a front-end / back-end bucket; every read
 * that ranks, compares or tracks promos leaves these out (the pull, the head-to-head group, the product average, the
 * playground, the tracking report and the backtest data). With no such promos nothing changes.
 */

/** True for a promo stored as not graded (its publication's type is its own group or not graded). */
export const isUngradedPromo = (promo: { bucket: string | null; bucketSource: string | null }): boolean => promo.bucket === null && promo.bucketSource === "publication";

export type UngradedSet = { promoIds: Set<string>; codeKeys: Set<string> };

/** The ungraded promos and every code of theirs. Deleted promos are left out (their codes rank again). */
export async function loadUngraded(tx: Prisma.TransactionClient): Promise<UngradedSet> {
  const promos = await tx.promo.findMany({ where: { ...NOT_DRAFT_PROMO, deletedAt: null, bucket: null, bucketSource: "publication" }, select: { id: true } });
  if (!promos.length) return { promoIds: new Set(), codeKeys: new Set() };
  const codes = await tx.promoCode.findMany({ where: { promoId: { in: promos.map((p) => p.id) } }, select: { codeKey: true } });
  return { promoIds: new Set(promos.map((p) => p.id)), codeKeys: new Set(codes.map((c) => c.codeKey)) };
}

/** True when a row (a prediction, a pull, a code) belongs to an ungraded promo, by its promo id or its code. */
export function isUngradedRow(set: UngradedSet, row: { promoId?: string | null; codeKey?: string | null }): boolean {
  return Boolean((row.promoId && set.promoIds.has(row.promoId)) || (row.codeKey && set.codeKeys.has(row.codeKey)));
}

/** Rows without the ungraded promos' rows. The same array when there are none. */
export function withoutUngraded<T extends { promoId?: string | null; codeKey?: string | null }>(set: UngradedSet, rows: T[]): T[] {
  if (!set.promoIds.size && !set.codeKeys.size) return rows;
  return rows.filter((row) => !isUngradedRow(set, row));
}
