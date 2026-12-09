"use server";

import { appendOrgAudit } from "@pubcommand/db";
import { redirect } from "next/navigation";
import { assertAgentMay, rootDomain } from "@/lib/auth";
import { brandHostMap, brandHostOf, forgetBrandHosts, hostOf } from "./brand-host";
import { roomsAction, withMessage } from "./guard";
import { setOrgRoomAddress } from "./org-address";
import { apiErrorMessage } from "./server";
import { roomsAt } from "../../../../../modules/rooms/rooms";

/**
 * Live Rooms → Room address (rooms.manage). Audited with targetType `brand_host` and
 * targetId = the brand id (Webinar Rooms' brandRef). A brand's own domain is connected in
 * Settings → Domains (target Live Rooms), not here: see features/rooms/domain-hosts.ts.
 */

const BACK = "/rooms/address";

type Ctx = Awaited<ReturnType<typeof roomsAction>>;

function audit(ctx: Ctx, action: string, metadata: Record<string, string | boolean | null> = {}) {
  return appendOrgAudit(ctx.resolved.id, { actorId: ctx.actorId, action, targetType: "brand_host", targetId: ctx.brand.id, metadata: { brandId: ctx.brand.id, app: "rooms", ...metadata } });
}

/**
 * "Use the PubCommand address" / "Go back to the PubCommand address": stores the organization's
 * PubCommand address as this brand's host in Rooms (org-address.ts). Only ever this brand.
 */
export async function useOrgRoomAddressAction() {
  await assertAgentMay("delete", "rooms");
  const ctx = await roomsAction("rooms.manage", BACK);
  const map = await brandHostMap(ctx.api);
  const before = brandHostOf(map, ctx.brand.id);
  const result = await setOrgRoomAddress(ctx.api, ctx.brand.id, ctx.resolved.slug, rootDomain());
  if (!result.ok) redirect(withMessage(BACK, "error", result.error));
  if (!result.changed) redirect(withMessage(BACK, "notice", `${ctx.brand.name}'s rooms already open on ${result.host}.`));
  await audit(ctx, "rooms.brand_host.org_default", { host: result.host, from: before });
  redirect(withMessage(BACK, "notice", `${ctx.brand.name}'s rooms now open on ${roomsAt(`https://${result.host}`, "/")}.`));
}

/**
 * "Keep rooms on <ROOMS_PUBLIC_URL host>": a fallback for a brand the boot step skipped (it gives
 * Free Market Society that host on its own). That host already serves Rooms with a certificate.
 */
export async function keepCurrentRoomAddressAction() {
  const ctx = await roomsAction("rooms.manage", BACK);
  const map = await brandHostMap(ctx.api);
  const host = hostOf(ctx.api.config.publicUrl);
  if (!map.supported || !host) redirect(withMessage(BACK, "error", "Webinar Rooms does not support brand addresses yet."));
  if (brandHostOf(map, ctx.brand.id)) redirect(withMessage(BACK, "error", "This brand already has an address."));
  try {
    await ctx.api.setBrandHost(ctx.brand.id, host);
  } catch (error) {
    redirect(withMessage(BACK, "error", apiErrorMessage(error)));
  }
  forgetBrandHosts();
  await audit(ctx, "rooms.brand_host.kept", { host });
  redirect(withMessage(BACK, "notice", `${ctx.brand.name}'s rooms stay on ${host}.`));
}
