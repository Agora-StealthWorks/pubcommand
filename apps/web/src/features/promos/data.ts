import { NOT_DRAFT_PROMO, tenantDb } from "@pubcommand/db";
import { currentAnalysis, isIncomplete, isStoredV2 } from "../../../../../modules/promo-studio/stored";
import { isStale } from "./server";
import { OWNER_VISIBLE } from "../promo-model/visibility";

export type PromoListItem = {
  id: string;
  title: string;
  status: string;
  score: number | null;
  createdAt: Date;
  publisher: string | null;
  isBestPerformer: boolean;
};

export async function listPromos(organizationId: string, brandId: string, q: string): Promise<PromoListItem[]> {
  const query = q.trim();
  const rows = await tenantDb(organizationId).promo.findMany({
    where: {
      ...NOT_DRAFT_PROMO,
      brandId,
      deletedAt: null,
      mergedIntoId: null,
      // "Platform admins only" promos are hidden from every organization, the owner included.
      AND: [OWNER_VISIBLE],
      ...(query
        ? {
            OR: [
              { title: { contains: query, mode: "insensitive" as const } },
              { publisher: { contains: query, mode: "insensitive" as const } },
              { product: { contains: query, mode: "insensitive" as const } },
              { promoCode: { contains: query, mode: "insensitive" as const } },
              { gurus: { has: query } },
            ],
          }
        : {}),
    },
    select: { id: true, title: true, analysisStatus: true, effectivenessScore: true, createdAt: true, updatedAt: true, publisher: true, isBestPerformer: true },
    orderBy: { createdAt: "desc" },
    take: 300,
  });
  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    status: isStale(row.analysisStatus, row.updatedAt) ? "FAILED" : row.analysisStatus,
    score: row.effectivenessScore,
    createdAt: row.createdAt,
    publisher: row.publisher,
    isBestPerformer: row.isBestPerformer,
  }));
}

/**
 * One promo of the brand with its analyses and files. An organization never opens a "Platform admins only" promo (its
 * own included); `console`: the admin console's workspace, which opens every promo.
 */
export async function loadPromo(organizationId: string, brandId: string, promoId: string, options: { console?: boolean } = {}) {
  if (!/^[0-9a-f-]{36}$/i.test(promoId)) return null;
  const db = tenantDb(organizationId);
  const promo = await db.promo.findFirst({ where: { ...NOT_DRAFT_PROMO, id: promoId, brandId, deletedAt: null, ...(options.console ? {} : { AND: [OWNER_VISIBLE] }) } });
  if (!promo) return null;
  const [analyses, files] = await Promise.all([
    db.promoAnalysis.findMany({ where: { promoId }, orderBy: { version: "desc" }, select: { id: true, version: true, model: true, score: true, createdAt: true, result: true } }),
    db.promoFile.findMany({ where: { promoId }, orderBy: { createdAt: "asc" }, select: { id: true, kind: true, category: true, filename: true, size: true, mimeType: true, createdAt: true } }),
  ]);
  const stale = isStale(promo.analysisStatus, promo.updatedAt);
  const current = currentAnalysis(analyses);
  return {
    promo: {
      ...promo,
      analysisStatus: stale ? ("FAILED" as const) : promo.analysisStatus,
      analysisError: stale ? "The analysis was interrupted (the server restarted). Run it again." : promo.analysisError,
      pricePoint: promo.pricePoint == null ? null : Number(promo.pricePoint),
    },
    /** The current analysis (newest complete one); `result` is either saved shape (see stored.ts `isStoredV2`). */
    current: current ? { ...current, result: current.result as unknown } : null,
    /** Newest first; `incomplete` marks runs that stopped early. */
    history: analyses.map(({ result, ...rest }) => ({
      ...rest,
      incomplete: isIncomplete(result),
      /** For a run that stopped early: the sections it finished, and the ones it did not reach. */
      partial: isStoredV2(result) && result.truncated ? { sections: result.sections, missing: result.incomplete } : null,
    })),
    files,
  };
}

export type LoadedPromo = NonNullable<Awaited<ReturnType<typeof loadPromo>>>;
