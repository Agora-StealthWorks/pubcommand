import { can } from "@pubcommand/core";
import { getOrgContext } from "@/lib/org";
import { currentRequest } from "@/lib/request";

export type CalendarSettingsViewer = {
  organizationId: string;
  organizationName: string;
  actorId: string;
  brands: { id: string; name: string }[];
  /** Promo project stages and publishing schedules (settings.manage or editorial.settings). */
  canStages: boolean;
  /** The copy platform email (also copy-tools.settings, who set it in Copy tools before). */
  canEmail: boolean;
  copyTools: boolean;
};

type Subject = Parameters<typeof can>[0] & { membershipBrandId: string | null; entitledModuleIds: readonly string[] };

/**
 * The Calendar settings rule (promo project stages, publishing schedules): Owner and Admin (settings.manage) or
 * Calendar settings (editorial.settings), org-wide (not limited to one brand), with the Calendar app turned on.
 * The Editorial planner uses it to decide who gets the "edit the schedule" links.
 */
export function canCalendarSettings(subject: Subject, organizationId: string): boolean {
  if (subject.membershipBrandId) return false;
  if (!subject.entitledModuleIds.includes("editorial")) return false;
  const orgScope = { organizationId, brandId: null };
  return can(subject, "settings.manage", orgScope) || can(subject, "editorial.settings", orgScope);
}

/**
 * Settings → Calendar: Owner and Admin (settings.manage), or anyone given Calendar settings (editorial.settings).
 * The copy platform email section is also open to Copy tools settings (copy-tools.settings). Settings are by brand
 * ("Organization default" + each brand), so a member limited to one brand cannot open them.
 */
export async function calendarSettingsContext(slug?: string): Promise<CalendarSettingsViewer | null> {
  const request = await currentRequest();
  if (request.site.kind !== "org") return null;
  const ctx = await getOrgContext(slug ?? request.site.slug);
  if (ctx.kind !== "ok") return null;
  if (ctx.subject.membershipBrandId) return null;
  const orgScope = { organizationId: ctx.resolved.id, brandId: null };
  const admin = can(ctx.subject, "settings.manage", orgScope);
  const copyTools = ctx.subject.entitledModuleIds.includes("copy-tools");
  const canStages = canCalendarSettings(ctx.subject, ctx.resolved.id);
  const canEmail = copyTools && (canStages || admin || can(ctx.subject, "copy-tools.settings", orgScope));
  if (!canStages && !canEmail) return null;
  return {
    organizationId: ctx.resolved.id,
    organizationName: ctx.resolved.name,
    actorId: ctx.auth.user.id,
    brands: ctx.brands.map((b) => ({ id: b.id, name: b.name })),
    canStages,
    canEmail,
    copyTools,
  };
}

/** The list being edited: "default" (the organization default) or one of the organization's brands. */
export function settingsBrand(viewer: CalendarSettingsViewer, raw: string | null | undefined): { brandId: string | null; name: string } {
  const brand = viewer.brands.find((b) => b.id === raw);
  return brand ? { brandId: brand.id, name: brand.name } : { brandId: null, name: "Organization default" };
}
