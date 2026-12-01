"use server";

import { hasFullPlatformAccess } from "@pubcommand/core";
import { redirect } from "next/navigation";
import { readSession, readStaff, staffReady } from "@/lib/auth";
import { orgMutation } from "@/server/org-mutation";
import { setOrgSharing, setPlatformSharing } from "./sharing";

/** Console → Promo Model → Sharing: the platform switch. Platform admins only (super admin, admin); audited. */
export async function savePlatformPromoSharing(formData: FormData) {
  const auth = await readSession();
  if (!auth.user || !auth.session) redirect("/login");
  const staff = await readStaff(auth.user.id);
  if (!staff || !staffReady(staff, auth.session) || !hasFullPlatformAccess(staff.role)) {
    redirect(`/promo-model/sharing?error=${encodeURIComponent("Only platform admins can change sharing.")}`);
  }
  const enabled = formData.get("enabled") === "on";
  await setPlatformSharing(enabled, auth.user.id);
  redirect(`/promo-model/sharing?notice=${encodeURIComponent(enabled ? "Organizations can now see other organizations' promos shown to all organizations." : "Sharing between organizations is off.")}`);
}

/** Organization Settings → General → Promo sharing: the organization's opt-out. Org admins (settings.manage); audited. */
export async function saveOrgPromoSharing(formData: FormData) {
  const ctx = await orgMutation("settings.manage");
  const shareSentPromos = formData.get("shareSentPromos") === "on";
  const shareSentPromoCopy = formData.get("shareSentPromoCopy") === "on";
  await setOrgSharing(ctx.resolved.id, { shareSentPromos, shareSentPromoCopy }, ctx.auth.user.id);
  redirect(`/settings?notice=${encodeURIComponent("Promo sharing saved.")}#promo-sharing`);
}
