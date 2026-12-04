/**
 * The market promo library (plan §5.1): promos with ownership "external" (Paradigm, Banyan, Stansberry… captured by
 * PubCommand staff in the console workspace) that every organization may read as a shared swipe library. The list
 * itself is the collection read (collection.ts, `?scope=market`); this file opens one market promo read-only.
 *
 * Visibility (visibility.ts): an external promo's default is "All organizations"; a platform admin can make one
 * "Organization only" or "Platform admins only", and then only the console reads it.
 *
 * Server-only, read-only. Reads cross organizations, so they go through platformTx (bypass RLS) and are always
 * filtered to external promos that are not deleted and not merged into another promo.
 */
import { NOT_DRAFT_PROMO, platformTx, type Prisma } from "@pubcommand/db";
import { DISPLAY_SELECT, displayNamesOf, loadRegistryIndex, orgRegistry } from "./registry-links";
import { loadPromoModelView } from "./view";
import { MARKET_VISIBLE } from "./visibility";
import type { PromoModelView } from "./view-types";

/** The rows every market read starts from. */
export const MARKET_WHERE = { ...NOT_DRAFT_PROMO, ownership: "external", deletedAt: null, mergedIntoId: null } as const satisfies Prisma.PromoWhereInput;

export type MarketPromoView = { view: PromoModelView; title: string; publisher: string | null; gurus: string[] };

/**
 * One market promo's record, read-only: the owner's Promo Model view (loaded with the owner organization and brand),
 * with scoring turned off. Null unless the promo is external, not deleted and not merged, and (for an organization,
 * `platform` false) its visibility is "All organizations". The publisher and gurus are the registry records' names
 * (promos.publisher_ref_id, promo_gurus) as `viewerOrgId` sees the registry; the old text only for a promo with no link.
 */
export async function loadMarketPromoView(
  promoId: string,
  versionId?: string | null,
  options: { platform?: boolean; viewerOrgId?: string | null } = {},
): Promise<MarketPromoView | null> {
  if (!/^[0-9a-f-]{36}$/i.test(promoId)) return null;
  // An organization view must say who is looking (hidden publishers stay hidden); only the console sees everything.
  if (!options.platform && !options.viewerOrgId) return null;
  const promo = await platformTx((tx) =>
    tx.promo.findFirst({ where: { id: promoId, ...MARKET_WHERE, ...(options.platform ? {} : { AND: [MARKET_VISIBLE] }) }, select: { organizationId: true, brandId: true, title: true, ...DISPLAY_SELECT } }),
  );
  if (!promo) return null;
  const [view, index] = await Promise.all([loadPromoModelView(promo.organizationId, promo.brandId, promoId, versionId), loadRegistryIndex()]);
  if (!view) return null;
  const names = displayNamesOf(orgRegistry(index, options.platform ? null : (options.viewerOrgId ?? null)), promo);
  return { view: { ...view, canScore: false }, title: promo.title, publisher: names.publisher, gurus: names.gurus };
}
