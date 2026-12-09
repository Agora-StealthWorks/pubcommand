import { appendOrgAudit, tenantDb } from "@pubcommand/db";
import { brandHostMap, brandHostOf, forgetBrandHosts, orgRoomsHost } from "./brand-host";
import { RoomsApiError, roomsClient, roomsConfig, type RoomsClient } from "./client";
import { roomDomainFor } from "./room-address";

/**
 * The organization's PubCommand room address (`https://<org slug>.<root>/live/<room>`), stored as a
 * brand's host in Webinar Rooms. Server only.
 *
 * FMS safety: Free Market Society's rooms are live on ROOMS_PUBLIC_URL's host
 * (watch.freemarketsociety.org) with no stored host. So the organization address is never set for
 * brands in bulk. It is written only:
 * 1. when someone presses "Move rooms to …" / "Go back to the PubCommand address" (Room address),
 * 2. automatically for a brand's first room (`autoOrgRoomAddress`): a brand with no rooms has
 *    nothing open on ROOMS_PUBLIC_URL, so nothing live can move,
 * 3. when the organization's slug changes, for brands that already use the old organization address.
 */

export type OrgAddressResult = { ok: true; host: string; changed: boolean } | { ok: false; error: string };

/** Stores `<org slug>.<root>` as the brand's room host in Webinar Rooms. Never touches other brands. */
export async function setOrgRoomAddress(api: RoomsClient, brandId: string, orgSlug: string, rootDomain: string): Promise<OrgAddressResult> {
  const host = orgRoomsHost(orgSlug, rootDomain);
  if (!host) return { ok: false, error: "This PubCommand server has no public address for organizations (ROOT_DOMAIN), so rooms can't move there." };
  const map = await brandHostMap(api);
  if (!map.supported) return { ok: false, error: "Webinar Rooms does not support brand addresses yet. Update Webinar Rooms first." };
  if (brandHostOf(map, brandId) === host) return { ok: true, host, changed: false };
  try {
    await api.setBrandHost(brandId, host);
  } catch (error) {
    if (error instanceof RoomsApiError && error.code === "host_taken") {
      return {
        ok: false,
        error: `Another brand already uses ${host}. Webinar Rooms gives each address to one brand for now, so use your own domain for this brand.`,
      };
    }
    if (error instanceof RoomsApiError) return { ok: false, error: error.message };
    throw error;
  }
  forgetBrandHosts();
  return { ok: true, host, changed: true };
}

/**
 * A brand's first room was just created: give the brand the organization address if it has no
 * address yet and no domain being connected. `hadRooms` is read before the room was created.
 * Best effort: never fails the room creation. Returns the host when it was set.
 */
export async function autoOrgRoomAddress(input: {
  api: RoomsClient;
  organizationId: string;
  orgSlug: string;
  brandId: string;
  actorId: string;
  rootDomain: string;
  hadRooms: boolean;
}): Promise<string | null> {
  if (input.hadRooms) return null;
  try {
    const map = await brandHostMap(input.api);
    if (!map.supported || brandHostOf(map, input.brandId)) return null;
    if (await roomDomainFor(input.organizationId, input.brandId)) return null;
    const result = await setOrgRoomAddress(input.api, input.brandId, input.orgSlug, input.rootDomain);
    if (!result.ok || !result.changed) return null;
    await appendOrgAudit(input.organizationId, {
      actorId: input.actorId,
      action: "rooms.brand_host.org_default",
      targetType: "brand_host",
      targetId: input.brandId,
      metadata: { brandId: input.brandId, app: "rooms", host: result.host, automatic: true },
    });
    return result.host;
  } catch (error) {
    console.error("[rooms] could not set the organization room address", input.brandId, error);
    return null;
  }
}

/**
 * The organization's slug changed: brands whose rooms are on the old organization address move to
 * the new one (other brands, own domains and ROOMS_PUBLIC_URL are left alone). Best effort: never
 * fails the slug change. Returns how many brands moved.
 */
export async function moveOrgRoomAddresses(input: { organizationId: string; oldSlug: string; newSlug: string; actorId: string; rootDomain: string }): Promise<number> {
  if (input.oldSlug === input.newSlug) return 0;
  const config = roomsConfig();
  const oldHost = orgRoomsHost(input.oldSlug, input.rootDomain);
  if (!config || !oldHost) return 0;
  let moved = 0;
  try {
    const api = roomsClient(`pubcommand:${input.actorId}`, config);
    forgetBrandHosts();
    const map = await brandHostMap(api);
    if (!map.supported) return 0;
    const brands = await tenantDb(input.organizationId).brand.findMany({ select: { id: true } });
    for (const brand of brands) {
      if (brandHostOf(map, brand.id) !== oldHost) continue;
      const result = await setOrgRoomAddress(api, brand.id, input.newSlug, input.rootDomain);
      if (!result.ok) {
        console.error("[rooms] could not move the room address after a slug change", brand.id, result.error);
        continue;
      }
      moved += 1;
      await appendOrgAudit(input.organizationId, {
        actorId: input.actorId,
        action: "rooms.brand_host.slug_moved",
        targetType: "brand_host",
        targetId: brand.id,
        metadata: { brandId: brand.id, app: "rooms", host: result.host, from: oldHost },
      });
    }
  } catch (error) {
    console.error("[rooms] room addresses after a slug change", input.organizationId, error);
  }
  return moved;
}
