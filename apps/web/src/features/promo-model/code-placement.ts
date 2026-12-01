/**
 * Where a creative code's promo belongs: its organization, brand, ownership and registry links. Used by the jobs that
 * create promo records from codes (promo-model.results-records, promo-model.copy-import). docs/PROMO-MODEL.md
 * ("Where a code's promo goes").
 *
 * 1. Sales rows first: the code's main Reporting product (the most common affiliate and item code of its sales rows,
 *    reporting-products.ts) → the affiliate's registry publisher (name or alias, after an "AF:" prefix) → its
 *    publication with that pub code (or that name) → the publication's organization, else the publisher's linked
 *    organization. A publisher not linked to any organization sends the code to the console workspace: ownership
 *    "affiliate" when the affiliate starts with "AF:" (or the publisher is an affiliate), "external" for a competitor,
 *    "internal" otherwise.
 * 2. Fallback, when the sales rows name no registry publisher (no rows, a tie, an unmatched affiliate): the creative
 *    code's pub-code prefix (registry-core publicationFromCreativeCode, the longest registry pub code it starts with).
 * 3. Nothing found: the console workspace, "internal" ("affiliate" when the sales rows' affiliate starts with "AF:").
 *
 * Brand: the publication's Publication Setup brand, else its linked brand, else the brand its registry brand
 * (ispy_brands) links to, else the organization's first brand; always a brand of that organization.
 */
import { platformTx } from "@pubcommand/db";
import { publicationFromCreativeCode, type RegistryIndex } from "./registry-core";
import { mapProduct, splitAffiliate, type CodeProduct } from "./reporting-products";
import { loadCodeProducts } from "./reporting-products-db";

export type PublicationExtra = { id: string; linkedOrganizationId: string | null; linkedBrandId: string | null; calendarBrandId: string | null; calendarOrgId: string | null; ispyBrandLinkedBrandId: string | null };
export type OrgInfo = { id: string; name: string; brandIds: string[] };
export type Ownership = "internal" | "external" | "affiliate";

export type Placement = {
  organizationId: string | null;
  brandId: string | null;
  ownership: Ownership;
  publicationId: string | null;
  publisherId: string | null;
  /** How the organization was found. */
  via: "publication" | "publisher" | "console";
  /** Which rule placed it: the code's sales rows, its pub-code prefix, or neither. */
  rule: "sales" | "prefix" | "none";
};

export type PlacementContext = { index: RegistryIndex; sales: ReadonlyMap<string, CodeProduct>; extra: ReadonlyMap<string, PublicationExtra>; orgs: ReadonlyMap<string, OrgInfo> };

/** Publication links the registry index does not carry (organization, brands, Publication Setup), and organizations. */
export async function loadMappingFacts(publicationIds: string[]): Promise<{ extra: Map<string, PublicationExtra>; orgs: Map<string, OrgInfo> }> {
  return platformTx(async (tx) => {
    const pubs = publicationIds.length
      ? await tx.ispyPublication.findMany({
          where: { id: { in: publicationIds } },
          select: { id: true, linkedOrganizationId: true, linkedBrandId: true, linkedCalendarPublicationId: true, brand: { select: { linkedBrandId: true } } },
        })
      : [];
    const calIds = pubs.map((p) => p.linkedCalendarPublicationId).filter((x): x is string => Boolean(x));
    const cals = calIds.length ? await tx.calendarPublication.findMany({ where: { id: { in: calIds } }, select: { id: true, organizationId: true, brandId: true } }) : [];
    const calById = new Map(cals.map((c) => [c.id, c]));
    const extra = new Map<string, PublicationExtra>(
      pubs.map((p) => {
        const cal = p.linkedCalendarPublicationId ? calById.get(p.linkedCalendarPublicationId) : undefined;
        return [p.id, { id: p.id, linkedOrganizationId: p.linkedOrganizationId, linkedBrandId: p.linkedBrandId, calendarBrandId: cal?.brandId ?? null, calendarOrgId: cal?.organizationId ?? null, ispyBrandLinkedBrandId: p.brand?.linkedBrandId ?? null }];
      }),
    );
    const orgRows = await tx.organization.findMany({
      where: { deletedAt: null },
      select: { id: true, name: true, brands: { orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true } } },
    });
    const orgs = new Map<string, OrgInfo>(orgRows.map((o) => [o.id, { id: o.id, name: o.name, brandIds: o.brands.map((b) => b.id) }]));
    return { extra, orgs };
  });
}

/** The code's sales rows, as the registry sees them: its publisher and publication (or none). */
function fromSales(index: RegistryIndex, sales: CodeProduct | undefined): { publisherId: string | null; publicationId: string | null; isAffiliate: boolean } {
  if (!sales) return { publisherId: null, publicationId: null, isAffiliate: false };
  const m = mapProduct(index, { affiliate: sales.affiliate, itemCode: sales.itemCode, itemName: sales.itemName, rows: sales.rows, frontRows: 0, backRows: 0 });
  return { publisherId: m.publisherId, publicationId: m.publicationId, isAffiliate: m.isAffiliate };
}

/** Load what placing these codes needs: their sales rows' main products and the candidate publications' links. */
export async function loadPlacementContext(index: RegistryIndex, codeKeys: readonly string[]): Promise<PlacementContext> {
  const sales = await loadCodeProducts(codeKeys);
  const all = index.publishers.map((p) => p.id);
  const pubIds = new Set<string>();
  for (const key of codeKeys) {
    const s = fromSales(index, sales.get(key));
    if (s.publicationId) pubIds.add(s.publicationId);
    const prefix = publicationFromCreativeCode(index, key, all);
    if (prefix) pubIds.add(prefix);
  }
  const { extra, orgs } = await loadMappingFacts([...pubIds]);
  return { index, sales, extra, orgs };
}

/** Where a code's promo belongs (pure, given the context). See the file comment for the rules. */
export function placeCode(codeKey: string, ctx: Omit<PlacementContext, "sales"> & { sales?: ReadonlyMap<string, CodeProduct> }): Placement {
  const { index, extra, orgs } = ctx;
  const sales = ctx.sales?.get(codeKey);
  const s = fromSales(index, sales);
  const salesAffiliate = sales ? splitAffiliate(sales.affiliate).isAffiliate : false;
  let rule: Placement["rule"] = "sales";
  let publicationId = s.publicationId;
  let publisherId = s.publisherId;
  if (!publisherId) {
    publicationId = publicationFromCreativeCode(index, codeKey, index.publishers.map((p) => p.id));
    publisherId = publicationId ? (index.publicationById.get(publicationId)?.publisherId ?? null) : null;
    rule = publicationId ? "prefix" : "none";
  }
  const publisher = publisherId ? index.publisherById.get(publisherId) : undefined;
  const ext = publicationId ? extra.get(publicationId) : undefined;
  const live = (id: string | null | undefined) => (id && orgs.has(id) ? id : null);
  const fromPublication = live(ext?.linkedOrganizationId);
  const organizationId = fromPublication ?? live(publisher?.linkedOrganizationId);
  if (organizationId) {
    const brands = orgs.get(organizationId)!.brandIds;
    const inOrg = (id: string | null | undefined) => (id && brands.includes(id) ? id : null);
    const brandId =
      (ext?.calendarOrgId === organizationId ? inOrg(ext.calendarBrandId) : null) ?? inOrg(ext?.linkedBrandId) ?? inOrg(ext?.ispyBrandLinkedBrandId) ?? brands[0] ?? null;
    return { organizationId, brandId, ownership: "internal", publicationId, publisherId, via: fromPublication ? "publication" : "publisher", rule };
  }
  const type = publisher?.type ?? "UNKNOWN";
  let ownership: Ownership = "internal";
  if (rule === "sales") ownership = s.isAffiliate || type === "AFFILIATE" ? "affiliate" : type === "COMPETITOR" ? "external" : "internal";
  else if (type === "COMPETITOR" || type === "AFFILIATE") ownership = "external";
  else if (salesAffiliate) ownership = "affiliate";
  return { organizationId: null, brandId: null, ownership, publicationId, publisherId, via: "console", rule };
}
