/**
 * One promo of another organization, read-only: the profile behind "Sent by other organizations" and the console's
 * complete collection (docs/PROMO-MODEL.md, "Promos other organizations have sent").
 *
 * - An organization reads it only under the sharing rules (sharing.ts): platform switch on, the owner shares its sent
 *   promos, the promo is sent, not external, not in the console workspace, and its publisher is not hidden from the
 *   viewer. The copy (versions, breakdown, copy factors) only when the owner also shares the copy.
 * - The console (platform staff) reads any live promo of any organization.
 * Never returns money: the row is the directory's row (tier, grades, mail date), and the record view has scoring off.
 */
import { directoryRowOf, type DirectoryRow } from "./directory";
import { loadRegistryIndex, orgRegistry } from "./registry-links";
import { readPlatformSharing } from "./sharing";
import { loadPromoModelView } from "./view";
import type { PromoModelView } from "./view-types";

export type SharedPromo = {
  row: DirectoryRow;
  /** The promo's copy may be shown (versions, breakdown, factors): `view` is set. */
  copyShared: boolean;
  view: PromoModelView | null;
  /** The console only: who owns it. */
  owner: { organizationId: string; organizationName: string; organizationSlug: string; brandName: string } | null;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The promo for this viewer, or null when the viewer may not read it (or it is gone, merged or the viewer's own). */
export async function loadSharedPromo(viewer: { organizationId: string; console: boolean }, promoId: string, versionId?: string | null): Promise<SharedPromo | null> {
  if (!UUID.test(promoId)) return null;
  if (!viewer.console && !(await readPlatformSharing())) return null;
  const full = await loadRegistryIndex();
  const index = viewer.console ? full : orgRegistry(full, viewer.organizationId);
  const found = await directoryRowOf(promoId, index, viewer.console ? null : viewer.organizationId);
  if (!found) return null;
  const { row, source } = found;
  if (!viewer.console && source.publisherId && !index.publisherById.has(source.publisherId)) return null;
  const copyShared = viewer.console || source.sharesCopy;
  const view = copyShared ? await loadPromoModelView(source.organizationId, source.brandId, promoId, versionId) : null;
  return {
    row,
    copyShared,
    view: view ? { ...view, canScore: false } : null,
    owner: viewer.console ? { organizationId: source.organizationId, organizationName: source.organizationName, organizationSlug: source.organizationSlug, brandName: source.brandName } : null,
  };
}
