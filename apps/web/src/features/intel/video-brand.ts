import { tenantDb } from "@pubcommand/db";

/**
 * A VidRipper capture lives in one brand of its organization, and an organization site opens the current brand's
 * videos only. A capture the extension placed by its creative code (e.g. Banyan Hill → Money and Markets) is often in
 * another brand than the one the person has open, so its link would say "Page not found". These helpers let the video
 * page switch to the capture's brand instead, the way a promo of another brand opens (promo-studio/[promoId]/brand).
 */

/** The brand a live capture of this organization belongs to, or null (no such capture, deleted, bad id). */
export async function videoBrandId(organizationId: string, videoId: string): Promise<string | null> {
  if (!/^[0-9a-f-]{36}$/i.test(videoId)) return null;
  const row = await tenantDb(organizationId).intelVideo.findFirst({ where: { id: videoId, deletedAt: null }, select: { brandId: true } });
  return row?.brandId ?? null;
}

/**
 * The brand to switch to so this person can open the capture, or null when there is nothing to switch to: the capture
 * is already in the current brand, its brand is not one of this organization's brands, or the person is limited to
 * another brand (a member limited to one brand never switches).
 */
export function brandToOpenVideo(input: { videoBrandId: string | null; currentBrandId: string; brandIds: readonly string[]; limitedToBrandId: string | null }): string | null {
  const { videoBrandId: target, currentBrandId, brandIds, limitedToBrandId } = input;
  if (!target || target === currentBrandId) return null;
  if (!brandIds.includes(target)) return null;
  if (limitedToBrandId && limitedToBrandId !== target) return null;
  return target;
}

/**
 * Whether the video page should send a capture it did not find to the brand switch: only on an organization site, only
 * when the capture exists in this organization, and never right after a switch (`switched`), so the page and the
 * switch route cannot redirect each other in a loop.
 */
export function shouldSwitchBrandForVideo(input: { inConsole: boolean; existsInOrganization: boolean; switched: boolean }): boolean {
  return !input.inConsole && !input.switched && input.existsInOrganization;
}
