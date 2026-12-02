import type { AccessSubject } from "@pubcommand/core";
import { tenantDb } from "@pubcommand/db";
import { ToolError } from "./tool-kit";

/**
 * "View as a role" for platform AI agents (as_role on open_page, browse_page, screenshot_page,
 * qa_page): the page renders with what a member with that role gets, never more than the
 * agent's own full access. The role's subject is narrowed to the full-access subject: only apps
 * both entitle, only permissions the full subject knows, and every exclusion of either.
 */
export function narrowSubject<T extends AccessSubject>(role: T | null, full: AccessSubject | null): T | null {
  if (!role || !full || role.organizationId !== full.organizationId) return null;
  const fullModules = new Set(full.entitledModuleIds);
  const fullAllowed = new Set(full.grants.filter((grant) => grant.effect === "allow").map((grant) => grant.permission));
  return {
    ...role,
    // Same user as the pass (the agent), so per-user exclusions keep applying.
    userId: full.userId,
    entitledModuleIds: role.entitledModuleIds.filter((moduleId) => fullModules.has(moduleId)),
    grants: role.grants.filter((grant) => grant.effect === "deny" || fullAllowed.has(grant.permission)),
    exclusions: [...role.exclusions, ...full.exclusions],
    permissionModules: Object.fromEntries(Object.entries(role.permissionModules).filter(([permission, moduleId]) => full.permissionModules[permission] === moduleId)),
  };
}

/** Role slugs are lowercase words with dashes (e.g. user, editor, admin). */
export function readRoleSlug(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const slug = value.trim().toLowerCase();
  return /^[a-z0-9][a-z0-9-]{0,62}$/.test(slug) ? slug : null;
}

/** The slug of a role that exists in the organization, or a ToolError listing its roles. */
export async function roleSlugIn(organizationId: string, value: unknown): Promise<string> {
  const roles = await tenantDb(organizationId).role.findMany({ orderBy: { name: "asc" }, select: { slug: true, name: true } });
  const wanted = readRoleSlug(value);
  const role = wanted ? roles.find((r) => r.slug === wanted || r.name.toLowerCase() === wanted) : null;
  if (!role) throw new ToolError(`No role "${String(value).slice(0, 60)}" in that organization. Roles: ${roles.map((r) => r.slug).join(", ") || "none"}.`);
  return role.slug;
}
