"use server";

import { hasFullPlatformAccess } from "@pubcommand/core";
import { redirect } from "next/navigation";
import { readSession, readStaff, staffReady } from "@/lib/auth";
import { DraftVisibilityError, isVisibility, setPromoVisibility, VISIBILITY_LABEL } from "./visibility";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Where to go back to: a Promo Analyzer path on this host only (the promo's page). */
function back(raw: FormDataEntryValue | null): string {
  const path = typeof raw === "string" ? raw.trim() : "";
  return /^\/promo-studio(?:[/?#]|$)/.test(path) && !path.startsWith("//") && !/[\r\n\\]/.test(path) ? path.slice(0, 2000) : "/promo-studio";
}

function withMessage(path: string, key: "notice" | "error", message: string): string {
  const [base, hash = ""] = path.split("#", 2) as [string, string?];
  const url = new URL(base!, "http://x");
  url.searchParams.delete("notice");
  url.searchParams.delete("error");
  url.searchParams.set(key, message);
  return `${url.pathname}${url.search}${hash ? `#${hash}` : ""}`;
}

/**
 * The console's Visibility dropdown, in the promo's own settings (the record's More → Details, a shared promo's Settings): Organization only / All organizations /
 * Platform admins only, or "default" to reset. Platform admins only (super admin, admin, the same as the Sharing switch).
 * Audited on the platform and the owning organization (visibility.ts#setPromoVisibility).
 */
export async function savePromoVisibility(formData: FormData) {
  const returnTo = back(formData.get("returnTo"));
  const auth = await readSession();
  if (!auth.user || !auth.session) redirect("/login");
  const staff = await readStaff(auth.user.id);
  if (!staff || !staffReady(staff, auth.session) || !hasFullPlatformAccess(staff.role)) {
    redirect(withMessage(returnTo, "error", "Only platform admins can change a promo's visibility."));
  }
  const promoId = String(formData.get("promoId") ?? "").trim().toLowerCase();
  const raw = String(formData.get("visibility") ?? "").trim();
  if (!UUID.test(promoId) || (raw !== "default" && !isVisibility(raw))) redirect(withMessage(returnTo, "error", "Choose a visibility."));
  let after: Awaited<ReturnType<typeof setPromoVisibility>>;
  try {
    after = await setPromoVisibility(promoId, raw === "default" ? null : (raw as Parameters<typeof setPromoVisibility>[1]), auth.user.id);
  } catch (error) {
    if (error instanceof DraftVisibilityError) redirect(withMessage(returnTo, "error", error.message));
    throw error;
  }
  if (!after) redirect(withMessage(returnTo, "error", "That promo no longer exists."));
  const label = VISIBILITY_LABEL[after.value];
  redirect(withMessage(returnTo, "notice", after.source === "default" ? `Visibility reset to the default: ${label}.` : `Visibility: ${label}.`));
}
