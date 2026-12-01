/**
 * The market promo library (plan §5.1): promos with ownership "external" (Paradigm, Banyan, Stansberry… captured by
 * PubCommand staff in the console workspace) that every organization may read as a shared swipe library.
 *
 * Visibility (visibility.ts): an external promo's default is "All organizations"; a platform admin can make one
 * "Organization only" or "Platform admins only", and then only the console reads it.
 *
 * Server-only, read-only. Reads cross organizations, so they go through platformTx (bypass RLS) and are always
 * filtered to external promos that are not deleted and not merged into another promo. Never returns money
 * (revenue, orders, price): the list carries the prediction band and the pull rank only.
 */
import { platformTx, type Prisma } from "@pubcommand/db";
import { normalizeCode } from "../../../../../modules/promo-studio/performance";
import { bucketOf } from "./pipeline";
import { loadPromoModelView } from "./view";
import { MARKET_VISIBLE } from "./visibility";
import type { PromoBand, PromoBucket, PromoModelView } from "./view-types";

export type MarketPromoFilters = {
  query?: string;
  /** A product (pub code), e.g. "TPU": matches the promo's product or a creative code that starts with it. */
  product?: string;
  bucket?: PromoBucket;
  band?: PromoBand;
  /** Only promos with copy to read (source text or a version). */
  hasCopy?: boolean;
  limit?: number;
  offset?: number;
  /** The console reads every market promo; organizations only those whose visibility is "All organizations". */
  platform?: boolean;
};

export type MarketPromoListItem = {
  id: string;
  title: string;
  publisher: string | null;
  gurus: string[];
  product: string | null;
  creativeCode: string | null;
  bucket: PromoBucket | null;
  promoType: string | null;
  /** "YYYY-MM" of the first mail month, or null. */
  mailMonth: string | null;
  prediction: { band: PromoBand; percentile: number } | null;
  /** The newest measured pull rank (0–1] of the creative code, or null. */
  pullRank: number | null;
};

const MAX_LIMIT = 200;
const band = (b: string): PromoBand => (b === "low" || b === "high" ? b : "middle");

/** The rows every market read starts from. */
export const MARKET_WHERE = { ownership: "external", deletedAt: null, mergedIntoId: null } as const satisfies Prisma.PromoWhereInput;

function bucketWhere(bucket: PromoBucket): Prisma.PromoWhereInput {
  const typed: Prisma.PromoWhereInput[] =
    bucket === "front_end"
      ? [{ promoType: { startsWith: "front", mode: "insensitive" } }]
      : [{ promoType: { startsWith: "back", mode: "insensitive" } }, { promoType: { contains: "mega", mode: "insensitive" } }];
  return { OR: [{ bucket }, { bucket: null, OR: typed }] };
}

/** Market promos for the Promo Analyzer's Market tab, newest first, with the total that matches. */
export async function listMarketPromos(filters: MarketPromoFilters = {}): Promise<{ items: MarketPromoListItem[]; total: number }> {
  const limit = Math.min(Math.max(filters.limit ?? 100, 1), MAX_LIMIT);
  const offset = Math.max(filters.offset ?? 0, 0);
  const query = filters.query?.trim() ?? "";
  const product = filters.product?.trim().toUpperCase().replace(/[^A-Z0-9]/g, "") ?? "";

  return platformTx(async (tx) => {
    const and: Prisma.PromoWhereInput[] = [MARKET_WHERE];
    if (!filters.platform) and.push(MARKET_VISIBLE);
    if (query) {
      and.push({
        OR: [
          { title: { contains: query, mode: "insensitive" } },
          { publisher: { contains: query, mode: "insensitive" } },
          { product: { contains: query, mode: "insensitive" } },
          { promoCode: { contains: query, mode: "insensitive" } },
          { gurus: { has: query } },
        ],
      });
    }
    if (product) and.push({ OR: [{ product: { equals: product, mode: "insensitive" } }, { codes: { some: { codeKey: { startsWith: product } } } }, { promoCode: { startsWith: product, mode: "insensitive" } }] });
    if (filters.bucket) and.push(bucketWhere(filters.bucket));
    if (filters.hasCopy) and.push({ OR: [{ sourceText: { not: "" } }, { versions: { some: {} } }] });
    if (filters.band) {
      const external = await tx.promo.findMany({ where: { ...MARKET_WHERE, currentPredictionId: { not: null } }, select: { currentPredictionId: true } });
      const ids = external.map((p) => p.currentPredictionId!);
      const banded = ids.length ? await tx.promoPrediction.findMany({ where: { id: { in: ids }, band: filters.band }, select: { id: true } }) : [];
      and.push({ currentPredictionId: { in: banded.map((p) => p.id) } });
    }
    const where: Prisma.PromoWhereInput = { AND: and };
    const [rows, total] = await Promise.all([
      tx.promo.findMany({
        where,
        orderBy: [{ mailMonth: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
        skip: offset,
        take: limit,
        select: {
          id: true, title: true, publisher: true, gurus: true, product: true, promoCode: true, bucket: true, promoType: true, mailMonth: true, currentPredictionId: true,
          codes: { where: { kind: "creative" }, orderBy: { createdAt: "asc" }, select: { code: true, codeKey: true } },
        },
      }),
      tx.promo.count({ where }),
    ]);

    const creative = (r: (typeof rows)[number]) => {
      const fromCodes = r.codes[0];
      if (fromCodes) return { code: fromCodes.code, key: fromCodes.codeKey };
      const first = (r.promoCode ?? "").split(/[,;\n]+/).map((s) => s.trim()).find(Boolean);
      return first ? { code: first, key: normalizeCode(first) } : null;
    };
    const predictionIds = rows.map((r) => r.currentPredictionId).filter((id): id is string => Boolean(id));
    const keys = [...new Set(rows.map((r) => creative(r)?.key).filter((k): k is string => Boolean(k)))];
    const [predictions, pulls] = await Promise.all([
      predictionIds.length ? tx.promoPrediction.findMany({ where: { id: { in: predictionIds } }, select: { id: true, band: true, percentile: true } }) : [],
      keys.length ? tx.promoPull.findMany({ where: { codeKey: { in: keys } }, orderBy: { computedAt: "desc" }, select: { codeKey: true, pullRank: true } }) : [],
    ]);
    const predictionById = new Map(predictions.map((p) => [p.id, p]));
    const pullByKey = new Map<string, number>();
    for (const p of pulls) if (!pullByKey.has(p.codeKey)) pullByKey.set(p.codeKey, p.pullRank);

    const items = rows.map((r): MarketPromoListItem => {
      const code = creative(r);
      const prediction = r.currentPredictionId ? predictionById.get(r.currentPredictionId) : undefined;
      return {
        id: r.id,
        title: r.title,
        publisher: r.publisher,
        gurus: r.gurus,
        product: r.product ?? (code ? code.key.slice(0, 3) || null : null),
        creativeCode: code?.code ?? null,
        bucket: bucketOf(r),
        promoType: r.promoType,
        mailMonth: r.mailMonth ? r.mailMonth.toISOString().slice(0, 7) : null,
        prediction: prediction ? { band: band(prediction.band), percentile: prediction.percentile } : null,
        pullRank: code ? (pullByKey.get(code.key) ?? null) : null,
      };
    });
    return { items, total };
  });
}

export type MarketPromoView = { view: PromoModelView; title: string; publisher: string | null; gurus: string[] };

/**
 * One market promo's record, read-only: the owner's Promo Model view (loaded with the owner organization and brand),
 * with scoring turned off. Null unless the promo is external, not deleted and not merged, and (for an organization,
 * `platform` false) its visibility is "All organizations".
 */
export async function loadMarketPromoView(promoId: string, versionId?: string | null, options: { platform?: boolean } = {}): Promise<MarketPromoView | null> {
  if (!/^[0-9a-f-]{36}$/i.test(promoId)) return null;
  const promo = await platformTx((tx) =>
    tx.promo.findFirst({ where: { id: promoId, ...MARKET_WHERE, ...(options.platform ? {} : { AND: [MARKET_VISIBLE] }) }, select: { organizationId: true, brandId: true, title: true, publisher: true, gurus: true } }),
  );
  if (!promo) return null;
  const view = await loadPromoModelView(promo.organizationId, promo.brandId, promoId, versionId);
  if (!view) return null;
  return { view: { ...view, canScore: false }, title: promo.title, publisher: promo.publisher, gurus: promo.gurus };
}
