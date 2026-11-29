import { can } from "@pubcommand/core";
import { getOrgContext, requestOrgSlug } from "@/lib/org";
import { currentRequest } from "@/lib/request";

export type IntelBrand = { id: string; name: string; niche?: string | null; audience?: string | null; complianceNotes?: string | null };

export type IntelScope = {
  organizationId: string;
  orgSlug: string;
  brand: IntelBrand;
  actorId: string;
  canWrite: boolean;
};

export type IntelAccess = { ok: true; scope: IntelScope } | { ok: false; error: string };

/** Where VidRipper lives on organization hosts (its pages are iSpy's video pages; see app/sites/org/[slug]/vidripper). */
export const VIDRIPPER_PATH = "/vidripper";

/**
 * Every Intel page, action and route calls this. Reading needs intel.read; writing
 * (competitors, uploads, Gmail, extraction, radar, sending to Promo Analyzer) needs intel.write.
 *
 * `app: "vidripper"` is for the video pages and actions (the VidRipper app): they need the VidRipper
 * app and vidripper.read / vidripper.write only, so switching VidRipper off (for everyone, for the
 * organization or for one member) always closes them. Organizations that had videos through iSpy
 * were given VidRipper by migration 20261129210000_user_profiles. The data is the same, per brand.
 */
export async function intelAccess(need: "read" | "write", slug?: string, app: "intel" | "vidripper" = "intel"): Promise<IntelAccess> {
  const request = await currentRequest();
  const orgSlug = slug ?? requestOrgSlug(request);
  const label = app === "vidripper" ? "VidRipper" : "Intel";
  if (!orgSlug) return { ok: false, error: `Open ${label} from your organization.` };
  const ctx = await getOrgContext(orgSlug);
  if (ctx.kind !== "ok") return { ok: false, error: "You are not signed in to this organization." };
  const apps: readonly ("vidripper" | "intel")[] = app === "vidripper" ? ["vidripper"] : ["intel"];
  const entitled = apps.filter((id) => ctx.subject.entitledModuleIds.includes(id));
  if (entitled.length === 0) return { ok: false, error: `${label} is turned off for this organization.` };
  const canRead = entitled.some((id) => can(ctx.subject, `${id}.read`, ctx.scope));
  const canWrite = entitled.some((id) => can(ctx.subject, `${id}.write`, ctx.scope));
  if (!canRead && !canWrite) return { ok: false, error: `You do not have access to ${label}.` };
  if (need === "write" && !canWrite) {
    return { ok: false, error: `You can view ${label} but not change it. Ask an admin for ${app === "vidripper" ? "vidripper.write" : "intel.write"}.` };
  }
  if (!ctx.brand) return { ok: false, error: "Add a brand in Settings first." };
  return {
    ok: true,
    scope: {
      organizationId: ctx.resolved.id,
      orgSlug: ctx.resolved.slug,
      brand: ctx.brand,
      actorId: ctx.auth.user.id,
      canWrite,
    },
  };
}

/** Sending an email to Promo Analyzer creates a promo, so it also needs that app and promo.write. */
export async function canUsePromoAnalyzer(slug?: string): Promise<boolean> {
  const request = await currentRequest();
  const orgSlug = slug ?? requestOrgSlug(request);
  if (!orgSlug) return false;
  const ctx = await getOrgContext(orgSlug);
  return ctx.kind === "ok" && ctx.subject.entitledModuleIds.includes("promo-studio") && can(ctx.subject, "promo.write", ctx.scope);
}
