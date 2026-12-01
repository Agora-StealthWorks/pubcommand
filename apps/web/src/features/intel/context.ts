import { appAccessSummary, buildSiteUrl, can, PLATFORM_PERMISSIONS, platformCan } from "@pubcommand/core";
import { loadEntitlementState, rawPrisma } from "@pubcommand/db";
import { readStaff, rootDomain, staffReady } from "@/lib/auth";
import { CONSOLE_ORG_SLUG } from "@/lib/console-workspace";
import { explainPromoAnalyzerBlock, type PromoAnalyzerBlock } from "./promo-analyzer-access";
import { getOrgContext, isConsoleRequest, requestOrgSlug } from "@/lib/org";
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

/**
 * True on the admin console's copy of the Intel/VidRipper pages: the console workspace, which only platform staff
 * with platform.brain.manage reach (lib/org consoleContext). The console reads every organization's videos.
 */
export async function isConsoleScope(scope: { orgSlug: string }): Promise<boolean> {
  return scope.orgSlug === CONSOLE_ORG_SLUG && isConsoleRequest(await currentRequest());
}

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

/**
 * Sending an email or video to Promo Analyzer creates a promo in this organization, so it also needs that app (module
 * id "promo-studio", entitled for the organization) and promo.write. Null when allowed; otherwise why not, in plain
 * words, with a link to where it is turned on when the viewer can turn it on.
 */
export async function promoAnalyzerBlock(slug?: string): Promise<PromoAnalyzerBlock | null> {
  const request = await currentRequest();
  const orgSlug = slug ?? requestOrgSlug(request);
  if (!orgSlug) return { message: "Open Promo Analyzer from your organization.", fix: null };
  const ctx = await getOrgContext(orgSlug);
  if (ctx.kind !== "ok") return { message: "You are not signed in to this organization.", fix: null };
  const canWrite = can(ctx.subject, "promo.write", ctx.scope);
  if (ctx.subject.entitledModuleIds.includes("promo-studio") && canWrite) return null;
  const state = await loadEntitlementState(ctx.resolved.id);
  if (!state) return { message: "This organization could not be loaded.", fix: null };
  const staff = await readStaff(ctx.auth.user.id);
  const staffCanFix = Boolean(staff && staffReady(staff, ctx.auth.session) && platformCan(staff.role, PLATFORM_PERMISSIONS.manageModules));
  const admin = (pathname: string) => buildSiteUrl({ rootDomain: rootDomain(), requestHost: ctx.request.host, site: { kind: "admin" }, pathname });
  const org = await rawPrisma().organization.findUnique({ where: { id: ctx.resolved.id }, select: { name: true } });
  return explainPromoAnalyzerBlock({
    organizationName: org?.name ?? orgSlug,
    app: { ...appAccessSummary("promo-studio", state), orgSwitchedOff: state.toggles["promo-studio"] === false },
    canWrite,
    links: {
      consoleApps: staffCanFix ? admin("/apps") : null,
      consoleOrg: staffCanFix ? `${admin(`/orgs/${ctx.resolved.id}`)}#apps` : null,
      settingsApps: can(ctx.subject, "settings.modules.manage", ctx.scope) ? "/settings/modules" : null,
      settingsUsers: can(ctx.subject, "settings.users.manage", ctx.scope) ? "/settings/users" : null,
    },
  });
}

/** True when this viewer may send to Promo Analyzer here (promoAnalyzerBlock says why not). */
export async function canUsePromoAnalyzer(slug?: string): Promise<boolean> {
  return (await promoAnalyzerBlock(slug)) === null;
}

/** The flash message for an action that was refused: the plain reason (the page shows the link). */
export async function promoAnalyzerRefusal(slug?: string): Promise<string | null> {
  return (await promoAnalyzerBlock(slug))?.message ?? null;
}
