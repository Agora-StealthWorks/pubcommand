import { BUILT_IN_MEMBER_ROLES, adjustableModule, builtInRolePermissions, type ClassifiedPermission } from "./member-access";
import type { ModuleManifest } from "./modules";
import type { AccessGrant } from "./permissions";
import { LOCKED_ROLE_SLUGS, SELF_LOCKOUT_PERMISSIONS, roleAppLevelOptions, roleAppLevelPermissions, roleGrantChangeBlocked } from "./role-access";
import { slugifyName } from "./slug";

/**
 * Platform role templates and user groups (Admin console → Roles).
 *
 * A template is a platform-wide role: a set of permission keys. Every organization has a role
 * with the template's slug that follows it, app by app, except the apps that organization has
 * customized ("overridden"). Groups add app access on top of a member's role. `can()` stays the
 * only check: templates become ordinary role_permissions rows, groups become allow grants in the
 * access subject, member exclusions still win and the org's entitlement caps everything.
 */

export const SYSTEM_ROLE_TEMPLATES = [
  { slug: "owner", name: "Owner", description: "Always has every permission in every app the organization has." },
  { slug: "admin", name: "Admin", description: "Every app and every Settings page: users, roles, apps, domains." },
  ...BUILT_IN_MEMBER_ROLES,
] as const;

export type SystemRoleTemplateSlug = (typeof SYSTEM_ROLE_TEMPLATES)[number]["slug"];

export function isSystemRoleTemplateSlug(slug: string): slug is SystemRoleTemplateSlug {
  return SYSTEM_ROLE_TEMPLATES.some((template) => template.slug === slug);
}

/** The permissions a system template starts with: the same sets organizations got before templates existed. */
export function systemTemplatePermissions(slug: SystemRoleTemplateSlug, manifests: readonly ModuleManifest[]): string[] {
  if (slug === "owner" || slug === "admin") {
    return [...new Set(manifests.flatMap((manifest) => manifest.permissions.map((permission) => permission.key)))].sort();
  }
  return builtInRolePermissions(slug, manifests);
}

/** Permission key → the app (module id) it belongs to. */
export function permissionModuleMap(classified: readonly ClassifiedPermission[]): Record<string, string> {
  return Object.fromEntries(classified.map((permission) => [permission.key, permission.moduleId]));
}

function keysOfModule(keys: Iterable<string>, moduleOf: Readonly<Record<string, string>>, moduleId: string): string[] {
  return [...new Set([...keys].filter((key) => moduleOf[key] === moduleId))].sort();
}

/** Apps where a role's grants are not the same as the template's. Unknown (retired) keys are ignored. */
export function modulesDifferingFromTemplate(input: {
  current: readonly string[];
  template: readonly string[];
  moduleOf: Readonly<Record<string, string>>;
}): string[] {
  const modules = new Set([...input.current, ...input.template].map((key) => input.moduleOf[key]).filter((id): id is string => Boolean(id)));
  return [...modules]
    .filter((moduleId) => keysOfModule(input.current, input.moduleOf, moduleId).join() !== keysOfModule(input.template, input.moduleOf, moduleId).join())
    .sort();
}

/**
 * What to add and remove so an organization's role follows its template in every app that
 * organization has not customized. Customized apps and unknown (retired) keys are left alone.
 * Every app is copied, not only the ones the organization has today: `can()` checks entitlement
 * first, so the grants do nothing until the app is turned on, and then they are already right.
 */
export function templateRoleChanges(input: {
  current: readonly string[];
  template: readonly string[];
  overridden: readonly string[];
  moduleOf: Readonly<Record<string, string>>;
}): { add: string[]; remove: string[] } {
  const overridden = new Set(input.overridden);
  const follows = (key: string) => {
    const moduleId = input.moduleOf[key];
    return Boolean(moduleId) && !overridden.has(moduleId as string);
  };
  const current = new Set(input.current);
  const desired = new Set(input.template.filter(follows));
  return {
    add: [...desired].filter((key) => !current.has(key)).sort(),
    remove: [...current].filter((key) => follows(key) && !desired.has(key)).sort(),
  };
}

/**
 * After an org admin saves some apps of a role that follows a template: apps that now differ
 * from the template are marked customized, apps that match it again are not.
 */
export function overridesAfterSave(input: {
  saved: readonly string[];
  template: readonly string[];
  touchedModules: readonly string[];
  moduleOf: Readonly<Record<string, string>>;
}): { mark: string[]; clear: string[] } {
  const differing = new Set(modulesDifferingFromTemplate({ current: input.saved, template: input.template, moduleOf: input.moduleOf }));
  const touched = [...new Set(input.touchedModules)].sort();
  return { mark: touched.filter((id) => differing.has(id)), clear: touched.filter((id) => !differing.has(id)) };
}

/** Guard for an org admin changing an app's access on a role. Returns a message, or null when allowed. */
export function roleOverrideBlocked(input: { roleSlug: string; isActorsRole: boolean; remove: readonly string[]; moduleEntitled: boolean }): string | null {
  if (!input.moduleEntitled) return "This organization does not have that app.";
  return roleGrantChangeBlocked(input);
}

/** Guard for platform staff saving a template's grants. */
export function templateGrantChangeBlocked(input: { slug: string; remove: readonly string[] }): string | null {
  if (LOCKED_ROLE_SLUGS.includes(input.slug)) return "The Owner role always has every permission and cannot be changed.";
  if (input.slug === "admin" && input.remove.some((key) => SELF_LOCKOUT_PERMISSIONS.includes(key))) {
    return "The Admin role always keeps managing users and roles, so no organization is locked out of Settings.";
  }
  return null;
}

export type NamedDraft = { ok: true; name: string; slug: string; description: string } | { ok: false; message: string };

/** Name, slug and description for a new template or group. */
export function validateNamedDraft(input: { name: string; description?: string }, kind: "role" | "group"): NamedDraft {
  const name = input.name.trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 60) return { ok: false, message: `Enter a ${kind} name (2-60 characters).` };
  const slug = slugifyName(name);
  if (slug.length < 2) return { ok: false, message: `Use letters or numbers in the ${kind} name.` };
  const description = (input.description ?? "").trim().replace(/\s+/g, " ").slice(0, 300);
  return { ok: true, name, slug, description };
}

/** A template can be deleted unless it is built in. Org roles that follow it are handled by the caller. */
export function templateDeleteBlocked(template: { slug: string; isSystem: boolean }): string | null {
  if (template.isSystem || isSystemRoleTemplateSlug(template.slug)) return "Built-in roles cannot be deleted.";
  return null;
}

// Groups ---------------------------------------------------------------------

export type GroupAppLevel = "VIEW" | "EDIT" | "MANAGE";

const GROUP_RANK: Record<GroupAppLevel, number> = { VIEW: 1, EDIT: 2, MANAGE: 3 };

/** The roleId group grants carry in an access subject (not a real role). */
export const GROUP_ACCESS_ROLE_ID = "user-group";

export function parseGroupAppChoice(value: string): GroupAppLevel | "NONE" | null {
  return value === "NONE" || value === "VIEW" || value === "EDIT" || value === "MANAGE" ? value : null;
}

/** Levels a group can give in an app (No access is "no row"). */
export function groupLevelOptions(moduleId: string, classified: readonly ClassifiedPermission[]): GroupAppLevel[] {
  return roleAppLevelOptions(moduleId, classified).filter((level): level is GroupAppLevel => level !== "NONE");
}

/** Several groups can give the same app: the highest level wins. */
export function mergeGroupLevels(rows: readonly { moduleId: string; level: GroupAppLevel }[]): Record<string, GroupAppLevel> {
  const out: Record<string, GroupAppLevel> = {};
  for (const row of rows) {
    const have = out[row.moduleId];
    if (!have || GROUP_RANK[row.level] > GROUP_RANK[have]) out[row.moduleId] = row.level;
  }
  return out;
}

/**
 * Allow grants for a member's merged group levels. Groups only add access: a member's own
 * exclusions (Settings → Users: No access / View) still beat them, and `can()` still checks
 * the organization's entitlement first, so a group never reaches an app the org does not have.
 */
export function groupAccessGrants(input: { levels: Readonly<Record<string, GroupAppLevel>>; classified: readonly ClassifiedPermission[] }): AccessGrant[] {
  const keys = new Set<string>();
  for (const [moduleId, level] of Object.entries(input.levels)) {
    for (const key of roleAppLevelPermissions(moduleId, level, input.classified)) keys.add(key);
  }
  return [...keys].sort().map((permission) => ({ permission, effect: "allow", brandId: null, workspaceId: null, roleId: GROUP_ACCESS_ROLE_ID }));
}

/** Guard for setting a group's access in one app. `moduleEntitled` is always true for platform groups. */
export function groupAppChangeBlocked(input: {
  moduleId: string;
  level: GroupAppLevel | "NONE";
  moduleEntitled: boolean;
  classified: readonly ClassifiedPermission[];
}): string | null {
  if (!input.moduleEntitled) return "This organization does not have that app.";
  if (!adjustableModule(input.moduleId, input.classified)) return "That app's access is set by role only.";
  const options = groupLevelOptions(input.moduleId, input.classified);
  if (input.level !== "NONE" && !options.includes(input.level)) return "That level does not exist for this app.";
  return null;
}

/** What to write so a group holds `desired` in the listed apps. Apps not in `desired` are not touched. */
export function groupAppChanges(input: {
  current: Readonly<Record<string, GroupAppLevel>>;
  desired: Readonly<Record<string, GroupAppLevel | "NONE">>;
}): { set: { moduleId: string; level: GroupAppLevel }[]; remove: string[] } {
  const set: { moduleId: string; level: GroupAppLevel }[] = [];
  const remove: string[] = [];
  for (const [moduleId, level] of Object.entries(input.desired).sort(([a], [b]) => a.localeCompare(b))) {
    const have = input.current[moduleId];
    if (level === "NONE") {
      if (have) remove.push(moduleId);
    } else if (have !== level) {
      set.push({ moduleId, level });
    }
  }
  return { set, remove };
}
