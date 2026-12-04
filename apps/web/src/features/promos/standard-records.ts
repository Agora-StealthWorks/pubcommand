/**
 * Publishers & gurus (Promos → Promo Analyzer → Publishers & gurus): a read-only view of the standard records, the
 * Publications registry's publishers and gurus that the organization may see (orgRegistry), each with how many of the
 * organization's promos link to it by id (promos.publisher_ref_id, promo_gurus). Names come from the registry only:
 * they are edited in one place (Console → Publications), never per organization or brand.
 *
 * Server-only. The pure part (countRegistryLinks, standardRecordsView) is unit-tested; loadStandardRecords reads.
 */
import { NOT_DRAFT_PROMO, platformTx, tenantDb } from "@pubcommand/db";
import { OWNER_VISIBLE } from "../promo-model/visibility";
import { loadRegistryIndex, orgRegistry, type RegistryIndex } from "../promo-model/registry-links";

/** A promo's registry links: its publisher id and its guru ids. */
export type PromoLinkRow = { publisherRefId: string | null; guruIds: readonly string[] };

export type LinkCounts = { publishers: Map<string, number>; gurus: Map<string, number> };

export type StandardRecord = {
  id: string;
  name: string;
  /** Gurus: the name of the guru's main publisher (from the registry), when it has one the viewer may see. */
  publisherName?: string | null;
  promoCount: number;
};

export type StandardRecords = { publishers: StandardRecord[]; gurus: StandardRecord[] };

/** Promos per registry publisher and per registry guru, by id only (legacy text is never counted or matched here). */
export function countRegistryLinks(rows: readonly PromoLinkRow[]): LinkCounts {
  const publishers = new Map<string, number>();
  const gurus = new Map<string, number>();
  for (const row of rows) {
    if (row.publisherRefId) publishers.set(row.publisherRefId, (publishers.get(row.publisherRefId) ?? 0) + 1);
    for (const id of new Set(row.guruIds)) gurus.set(id, (gurus.get(id) ?? 0) + 1);
  }
  return { publishers, gurus };
}

const byCountThenName = (a: StandardRecord, b: StandardRecord) => b.promoCount - a.promoCount || a.name.localeCompare(b.name, "en", { sensitivity: "base" });

/**
 * The registry records to list, with their promo counts. Publishers: every publisher in `index` (publishing groups only
 * when a promo links to one). Gurus: the editors; contributor-only gurus (support staff) are left out. Records with
 * the most promos first, then by name.
 */
export function standardRecordsView(index: RegistryIndex, counts: LinkCounts): StandardRecords {
  const publishers = index.publishers
    .map((p) => ({ id: p.id, name: p.name, promoCount: counts.publishers.get(p.id) ?? 0, group: p.type === "GROUP" }))
    .filter((p) => !p.group || p.promoCount > 0)
    .map(({ id, name, promoCount }) => ({ id, name, promoCount }))
    .sort(byCountThenName);
  const gurus = index.gurus
    .filter((g) => !g.contributorOnly)
    .map((g) => ({
      id: g.id,
      name: g.name,
      publisherName: g.publisherId ? (index.publisherById.get(g.publisherId)?.name ?? null) : null,
      promoCount: counts.gurus.get(g.id) ?? 0,
    }))
    .sort(byCountThenName);
  return { publishers, gurus };
}

/**
 * The view for one organization: the registry it may see and its own live promos ("Platform admins only" promos left
 * out; a member limited to brands counts only theirs). `organizationId` null: the admin console, the whole registry
 * and every organization's promos.
 */
export async function loadStandardRecords(organizationId: string | null, options: { brandIds?: readonly string[] | null } = {}): Promise<StandardRecords> {
  const select = { publisherRefId: true, guruLinks: { select: { guruId: true } } } as const;
  const [fullIndex, promos] = await Promise.all([
    loadRegistryIndex(),
    organizationId
      ? tenantDb(organizationId).promo.findMany({
          where: { ...NOT_DRAFT_PROMO, organizationId, deletedAt: null, mergedIntoId: null, AND: [OWNER_VISIBLE], ...(options.brandIds ? { brandId: { in: [...options.brandIds] } } : {}) },
          select,
        })
      : platformTx((tx) => tx.promo.findMany({ where: { ...NOT_DRAFT_PROMO, deletedAt: null, mergedIntoId: null }, select })),
  ]);
  const index = organizationId ? orgRegistry(fullIndex, organizationId) : fullIndex;
  const counts = countRegistryLinks(promos.map((p) => ({ publisherRefId: p.publisherRefId, guruIds: p.guruLinks.map((g) => g.guruId) })));
  return standardRecordsView(index, counts);
}
