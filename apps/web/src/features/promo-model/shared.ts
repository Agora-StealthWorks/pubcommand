/**
 * One promo of another organization, read-only: the profile behind "Shared by other organizations" and the console's
 * complete collection (docs/PROMO-MODEL.md, "Who sees a promo").
 *
 * - Every launched promo is shown to every organization, with its copy and analysis (Stephen, 2026-12-10); only drafts
 *   are hidden. Market promos (staff captures) have their own page.
 * - The console (platform staff) reads any live promo of any organization.
 * Never returns money: the row is the directory's row (tier, grades, mail date), Reporting's results come without orders
 * or revenue, and the record view has scoring off. The owner organization's name is shown.
 * Another organization never sees draft versions (nor a draft's factors or prediction), nor registry records hidden from it.
 */
import { NOT_DRAFT_PROMO, platformTx } from "@pubcommand/db";
import { directoryRowOf, type DirectoryRow } from "./directory";
import { loadPromoRegistryFor, loadRegistryIndex, orgRegistry } from "./registry-links";
import { loadPromoModelView } from "./view";
import { loadPromoReporting, type PromoReportingResult } from "./reporting-results";
import type { PromoModelView } from "./view-types";

export type SharedPromo = {
  row: DirectoryRow;
  /** The promo's copy may be shown (versions, breakdown, factors): `view` is set. */
  copyShared: boolean;
  view: PromoModelView | null;
  /** Who owns it (organizations see the owner's name: promos are shared openly; the slug is set for the console only). */
  owner: { organizationId: string; organizationName: string; organizationSlug: string; brandName: string } | null;
  /** Captured by PubCommand staff (ownership external): the page says so instead of naming the console workspace. */
  capturedByStaff?: boolean;
  /** Results from Reporting (no money), or null. */
  reporting: PromoReportingResult | null;
  /** The console only: no registry publisher or no guru yet ("Add publisher and guru"). */
  missingLinks: boolean;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The version an organization may read: the asked one when it is not a draft, else the current, the primary or the
 * newest non-draft version; null when the promo has only drafts. `drafts`: the ids of its draft versions.
 */
async function sharedVersion(promoId: string, asked: string | null | undefined): Promise<{ versionId: string | null; drafts: Set<string> }> {
  const { versions, currentVersionId } = await platformTx(async (tx) => {
    const promo = await tx.promo.findUnique({ where: { ...NOT_DRAFT_PROMO, id: promoId }, select: { currentVersionId: true } });
    const versions = await tx.promoVersion.findMany({ where: { promoId }, orderBy: [{ createdAt: "desc" }, { id: "asc" }], select: { id: true, status: true, isPrimary: true } });
    return { versions, currentVersionId: promo?.currentVersionId ?? null };
  });
  const drafts = new Set(versions.filter((v) => v.status === "draft").map((v) => v.id));
  const open = versions.filter((v) => !drafts.has(v.id));
  const chosen = open.find((v) => v.id === asked) ?? open.find((v) => v.id === currentVersionId) ?? open.find((v) => v.isPrimary) ?? open[0] ?? null;
  return { versionId: chosen?.id ?? null, drafts };
}

/**
 * The owner's record view as another organization may see it: draft versions are left out (and a draft's version id
 * is ignored), no factors or prediction from a draft, the registry names as the viewer may see them, scoring off.
 */
async function viewForOrganization(organizationId: string, brandId: string, promoId: string, viewerOrgId: string, asked: string | null | undefined): Promise<PromoModelView | null> {
  const { versionId, drafts } = await sharedVersion(promoId, asked);
  const [view, registry] = await Promise.all([
    loadPromoModelView(organizationId, brandId, promoId, versionId),
    loadPromoRegistryFor(promoId, viewerOrgId),
  ]);
  if (!view) return null;
  let prediction = view.prediction;
  if (prediction) {
    const row = await platformTx((tx) => tx.promoPrediction.findUnique({ where: { id: prediction!.id }, select: { versionId: true } }));
    if (row?.versionId && drafts.has(row.versionId)) prediction = null;
  }
  return {
    ...view,
    canScore: false,
    registry,
    prediction,
    versions: view.versions.filter((v) => v.status !== "draft" && !drafts.has(v.id)),
    // With only drafts, the factors would be a draft's.
    factors: versionId ? view.factors : [],
  };
}

/** The promo for this viewer, or null when the viewer may not read it (or it is gone, merged or the viewer's own). */
export async function loadSharedPromo(viewer: { organizationId: string; console: boolean }, promoId: string, versionId?: string | null): Promise<SharedPromo | null> {
  if (!UUID.test(promoId)) return null;
  const full = await loadRegistryIndex();
  const index = viewer.console ? full : orgRegistry(full, viewer.organizationId);
  const found = await directoryRowOf(promoId, index, viewer.console ? null : viewer.organizationId);
  if (!found) return null;
  const { row, source } = found;
  // A market promo (captured by staff) opens on the market page instead, unless it is of the viewer's own publication.
  if (!viewer.console && !source.linkedToViewer && source.ownership === "external") return null;
  // Every launched promo is shared with its copy and analysis (Stephen, 2026-12-10). Registry records hidden from the
  // viewer are still left out of the names it is shown (index), but no longer hide the promo.
  const copyShared = true;
  const view = viewer.console
      ? await loadPromoModelView(source.organizationId, source.brandId, promoId, versionId).then((v) => (v ? { ...v, canScore: false } : null))
      : await viewForOrganization(source.organizationId, source.brandId, promoId, viewer.organizationId, versionId);
  return {
    row,
    copyShared,
    view,
    owner: { organizationId: source.organizationId, organizationName: source.organizationName, organizationSlug: viewer.console ? source.organizationSlug : "", brandName: source.brandName },
    // Captured by PubCommand staff (kept in the console workspace, whose name is a placeholder): said so, not named.
    capturedByStaff: source.ownership === "external",
    // Real results from Reporting: grades, lists, dates; never money for anyone but the owner (this is never the owner).
    // The console sees all of Reporting: orders and revenue over every sales row of the codes, with the details.
    reporting: await loadPromoReporting(source.organizationId, promoId, viewer.console ? { moneyFor: null, moneyAll: true } : { moneyFor: null, detail: false }),
    missingLinks: viewer.console && source.missingLinks,
  };
}
