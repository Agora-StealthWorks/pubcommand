"use server";

import { appendOrgAudit } from "@pubcommand/db";
import { redirect } from "next/navigation";
import { assertAgentMay, rootDomain } from "@/lib/auth";
import { brandHostMap, brandHostOf, forgetBrandHosts, hostOf } from "./brand-host";
import { roomsAction, withMessage } from "./guard";
import { setOrgRoomAddress } from "./org-address";
import { checkRoomDomain, clearVerified, connectRoomDomain, removeRoomDomain, roomDomainFor, roomsRailwayFromEnv, saveManualTarget } from "./room-address";
import { apiErrorMessage } from "./server";
import { roomsAt } from "../../../../../modules/rooms/rooms";

/**
 * Live Rooms → Room address (rooms.manage): the brand's own domain for its rooms.
 * Audited with targetType `brand_host` and targetId = the brand id (Webinar Rooms' brandRef).
 * The domain is written to Webinar Rooms only once it answers there over HTTPS.
 */

const BACK = "/rooms/address";

type Ctx = Awaited<ReturnType<typeof roomsAction>>;

function audit(ctx: Ctx, action: string, metadata: Record<string, string | boolean | null> = {}) {
  return appendOrgAudit(ctx.resolved.id, { actorId: ctx.actorId, action, targetType: "brand_host", targetId: ctx.brand.id, metadata: { brandId: ctx.brand.id, app: "rooms", ...metadata } });
}

function field(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim().slice(0, 300) : "";
}

/** "Connect domain": saves the domain and adds it to the Webinar Rooms Railway service when PubCommand can. */
export async function connectRoomAddressAction(formData: FormData) {
  const ctx = await roomsAction("rooms.manage", BACK);
  const map = await brandHostMap(ctx.api);
  if (!map.supported) redirect(withMessage(BACK, "error", "Webinar Rooms does not support brand addresses yet. Update Webinar Rooms first."));
  const reservedHosts = [hostOf(map.defaultOrigin), hostOf(ctx.api.config.publicUrl)].filter((h): h is string => !!h);
  const takenHosts = map.hosts.filter((h) => h.brandRef !== ctx.brand.id).map((h) => h.host.toLowerCase());
  const { client } = roomsRailwayFromEnv();
  const result = await connectRoomDomain(client, {
    organizationId: ctx.resolved.id,
    brandId: ctx.brand.id,
    actorId: ctx.actorId,
    input: field(formData, "host"),
    rootDomain: rootDomain(),
    reservedHosts,
    takenHosts,
  });
  if (!result.ok) redirect(withMessage(BACK, "error", result.error));
  await audit(ctx, "rooms.brand_host.set", { host: result.hostname, railway: result.railway });
  const next = result.railway === "auto" ? "Now add the DNS record below, then press Check again." : "A platform admin must add it to the Webinar Rooms service in Railway (steps below). Then add the DNS record and press Check again.";
  redirect(withMessage(BACK, result.warning ? "error" : "notice", result.warning ? `${result.hostname} saved. ${result.warning}` : `${result.hostname} saved. ${next}`));
}

/** "Save target" (manual setup): the CNAME target Railway showed the platform admin. */
export async function saveRoomAddressTargetAction(formData: FormData) {
  const ctx = await roomsAction("rooms.manage", BACK);
  const result = await saveManualTarget(ctx.resolved.id, ctx.brand.id, field(formData, "target"));
  if (!result.ok) redirect(withMessage(BACK, "error", result.error));
  await audit(ctx, "rooms.brand_host.target_saved", { target: result.target });
  redirect(withMessage(BACK, "notice", `Saved. Add the CNAME record pointing at ${result.target}, then press Check again.`));
}

/** "Check again": re-checks DNS, the certificate and that the domain answers as Live Rooms; once it does, rooms move there. */
export async function checkRoomAddressAction() {
  const ctx = await roomsAction("rooms.manage", BACK);
  const { client } = roomsRailwayFromEnv();
  const result = await checkRoomDomain({ railway: client }, ctx.resolved.id, ctx.brand.id);
  if (!result.ok) redirect(withMessage(BACK, "error", result.error));
  if (!result.verified) {
    await audit(ctx, "rooms.brand_host.checked", { host: result.hostname, verified: false });
    redirect(withMessage(BACK, "error", `${result.hostname} is not ready yet: ${result.detail ?? "waiting for DNS and the certificate."} It can take up to an hour after the DNS change.`));
  }
  const map = await brandHostMap(ctx.api);
  if (brandHostOf(map, ctx.brand.id) === result.hostname) redirect(withMessage(BACK, "notice", `${result.hostname} is working.`));
  let message: string;
  try {
    await ctx.api.setBrandHost(ctx.brand.id, result.hostname);
    message = `${result.hostname} is working. ${ctx.brand.name}'s rooms now open there.`;
  } catch (error) {
    const reason = apiErrorMessage(error);
    await clearVerified(ctx.resolved.id, ctx.brand.id, reason);
    redirect(withMessage(BACK, "error", `${result.hostname} works, but Webinar Rooms did not take it: ${reason}`));
  }
  forgetBrandHosts();
  await audit(ctx, "rooms.brand_host.verified", { host: result.hostname, verified: true });
  redirect(withMessage(BACK, "notice", message));
}

/**
 * "Move rooms to <org>.pubcommand.com/live" / "Go back to the PubCommand address": stores the
 * organization's PubCommand address as this brand's host in Rooms (org-address.ts), then removes
 * the brand's own domain from PubCommand and the Webinar Rooms Railway service, if it had one.
 * Only ever this brand: no other brand's address changes.
 */
export async function useOrgRoomAddressAction() {
  await assertAgentMay("delete", "rooms");
  const ctx = await roomsAction("rooms.manage", BACK);
  const before = brandHostOf(await brandHostMap(ctx.api), ctx.brand.id);
  const result = await setOrgRoomAddress(ctx.api, ctx.brand.id, ctx.resolved.slug, rootDomain());
  if (!result.ok) redirect(withMessage(BACK, "error", result.error));
  const pending = await roomDomainFor(ctx.resolved.id, ctx.brand.id);
  const { client } = roomsRailwayFromEnv();
  const removed = pending ? await removeRoomDomain(client, ctx.resolved.id, ctx.brand.id) : { hostname: null, railwayNote: null };
  if (!result.changed && !removed.hostname) redirect(withMessage(BACK, "notice", `${ctx.brand.name}'s rooms already open on ${result.host}.`));
  await audit(ctx, "rooms.brand_host.org_default", { host: result.host, from: before, removedDomain: removed.hostname });
  const note = removed.railwayNote ? ` ${removed.railwayNote}` : "";
  redirect(withMessage(BACK, "notice", `${ctx.brand.name}'s rooms now open on ${roomsAt(`https://${result.host}`, "/")}.${note}`));
}

/** "Cancel this domain": drops a domain still being set up. The rooms stay where they are. */
export async function cancelRoomDomainAction() {
  await assertAgentMay("delete", "rooms");
  const ctx = await roomsAction("rooms.manage", BACK);
  const pending = await roomDomainFor(ctx.resolved.id, ctx.brand.id);
  if (!pending) redirect(withMessage(BACK, "notice", "There is no domain being set up."));
  if (brandHostOf(await brandHostMap(ctx.api), ctx.brand.id) === pending.hostname) {
    redirect(withMessage(BACK, "error", `${pending.hostname} is already live. Use "Go back to the PubCommand address" to move the rooms first.`));
  }
  const { client } = roomsRailwayFromEnv();
  const removed = await removeRoomDomain(client, ctx.resolved.id, ctx.brand.id);
  await audit(ctx, "rooms.brand_host.cancelled", { host: removed.hostname });
  const note = removed.railwayNote ? ` ${removed.railwayNote}` : "";
  redirect(withMessage(BACK, "notice", `${removed.hostname ?? "The domain"} was removed. The rooms stay where they are.${note}`));
}

/**
 * "Keep rooms on <ROOMS_PUBLIC_URL host>": stores ROOMS_PUBLIC_URL's host as this brand's address in
 * Rooms. That host already serves Rooms with a certificate, so no check is needed. Meant for the
 * brand whose domain Rooms has always used (Free Market Society), before the default address is on.
 */
export async function keepCurrentRoomAddressAction() {
  const ctx = await roomsAction("rooms.manage", BACK);
  const map = await brandHostMap(ctx.api);
  const host = hostOf(ctx.api.config.publicUrl);
  if (!map.supported || !host) redirect(withMessage(BACK, "error", "Webinar Rooms does not support brand addresses yet."));
  if (brandHostOf(map, ctx.brand.id)) redirect(withMessage(BACK, "error", "This brand already has its own address. Use the PubCommand address first to change it."));
  if (host === hostOf(map.defaultOrigin)) redirect(withMessage(BACK, "error", "That is already the default address."));
  try {
    await ctx.api.setBrandHost(ctx.brand.id, host);
  } catch (error) {
    redirect(withMessage(BACK, "error", apiErrorMessage(error)));
  }
  forgetBrandHosts();
  await audit(ctx, "rooms.brand_host.kept", { host });
  redirect(withMessage(BACK, "notice", `${ctx.brand.name}'s rooms stay on ${host}.`));
}
