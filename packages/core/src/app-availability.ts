/**
 * Platform-wide app settings (Admin → Apps), stored in platform_settings:
 *
 *   disabled_apps = { disabled: string[] }   apps switched off for every organization
 *   default_apps  = { byNiche: { finance?, health?, general? } }   apps a new organization starts with on
 *
 * Pure: the web app and the database package read the rows and pass the values in.
 */

import { isAlwaysOnModule } from "./entitlements";
import { NICHES, type Niche } from "./brand";

export const DISABLED_APPS_SETTING_KEY = "disabled_apps";
export const DEFAULT_APPS_SETTING_KEY = "default_apps";

function idList(value: unknown): string[] | null {
  return Array.isArray(value) ? [...new Set(value.filter((id): id is string => typeof id === "string" && id.length > 0))] : null;
}

/** The globally disabled app ids from the stored value. Always-on modules (Settings) can never be disabled. */
export function parseDisabledApps(value: unknown): string[] {
  const list = value && typeof value === "object" && !Array.isArray(value) ? idList((value as { disabled?: unknown }).disabled) : null;
  return (list ?? []).filter((id) => !isAlwaysOnModule(id)).sort();
}

/** The list after switching one app off (disabled = true) or back on for everyone. */
export function withAppDisabled(current: readonly string[], moduleId: string, disabled: boolean): string[] {
  if (isAlwaysOnModule(moduleId)) return [...current].sort();
  const next = new Set(current);
  if (disabled) next.add(moduleId);
  else next.delete(moduleId);
  return [...next].sort();
}

export function isGloballyDisabled(moduleId: string, disabled: readonly string[] | null | undefined): boolean {
  return !isAlwaysOnModule(moduleId) && Boolean(disabled?.includes(moduleId));
}

/**
 * Default apps per niche from the stored value. A niche never saved falls back to the General
 * list, then to the older single list ({ enabled }), then to null (every plan app starts on).
 */
export function parseDefaultAppsByNiche(value: unknown): Record<Niche, string[] | null> {
  const stored = value && typeof value === "object" && !Array.isArray(value) ? (value as { byNiche?: unknown; enabled?: unknown }) : {};
  const byNiche = stored.byNiche && typeof stored.byNiche === "object" && !Array.isArray(stored.byNiche) ? (stored.byNiche as Record<string, unknown>) : {};
  const legacy = idList(stored.enabled);
  const general = idList(byNiche.general) ?? legacy;
  return Object.fromEntries(NICHES.map((niche) => [niche, niche === "general" ? general : (idList(byNiche[niche]) ?? general)])) as Record<Niche, string[] | null>;
}

/** Which niches have their own saved list (the rest use the General fallback). */
export function nichesWithOwnDefaults(value: unknown): Niche[] {
  const stored = value && typeof value === "object" && !Array.isArray(value) ? (value as { byNiche?: unknown; enabled?: unknown }) : {};
  const byNiche = stored.byNiche && typeof stored.byNiche === "object" && !Array.isArray(stored.byNiche) ? (stored.byNiche as Record<string, unknown>) : {};
  return NICHES.filter((niche) => idList(byNiche[niche]) !== null || (niche === "general" && idList(stored.enabled) !== null));
}

/**
 * The apps a new organization of this niche starts with switched on: the niche's defaults
 * (null = every plan app) minus anything switched off for everyone.
 */
export function startingApps(input: {
  niche: Niche;
  planModuleIds: readonly string[];
  defaultsByNiche: Record<Niche, string[] | null>;
  disabled?: readonly string[] | null;
}): string[] {
  const defaults = input.defaultsByNiche[input.niche];
  const base = defaults ? input.planModuleIds.filter((id) => defaults.includes(id)) : [...input.planModuleIds];
  return base.filter((id) => !isGloballyDisabled(id, input.disabled)).sort();
}
