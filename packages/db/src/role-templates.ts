import {
  SYSTEM_ROLE_TEMPLATES,
  classifyPermissions,
  groupAccessGrants,
  isSystemRoleTemplateSlug,
  mergeGroupLevels,
  modulesDifferingFromTemplate,
  permissionModuleMap,
  roleGrantChangeBlocked,
  systemTemplatePermissions,
  templateRoleChanges,
  type AccessGrant,
  type GroupAppLevel,
} from "@pubcommand/core";
import { moduleRegistry } from "@pubcommand/modules";
import type { Prisma } from "@prisma/client";
import { rawPrisma } from "./client";
import { platformTx } from "./entitlements";
import { tenantDb } from "./tenant";

/**
 * Platform role templates (Admin console → Roles) and how organizations' roles follow them.
 * Pure rules are in @pubcommand/core (role-templates.ts); this file only reads and writes.
 *
 * - Every template has a role with the same slug in every organization (roles.template_id).
 * - That role's role_permissions follow the template in every app the organization has not
 *   customized (role_app_overrides). Customized apps keep the organization's own grants.
 * - The Owner role is linked but never synced: it always has every permission (ensureOwnerPermissions).
 * - Everything here is idempotent: boot runs it for every organization, the console runs it after a change.
 */

export type RoleTemplateRecord = { id: string; slug: string; name: string; description: string; isSystem: boolean; permissions: string[] };

function moduleMap(): Record<string, string> {
  return permissionModuleMap(classifyPermissions(moduleRegistry.all()));
}

async function bypass(tx: Prisma.TransactionClient): Promise<void> {
  await tx.$executeRaw`SELECT set_config('app.bypass_rls', 'on', true)`;
}

/**
 * Creates the built-in Owner, Admin, Editor and User templates when missing. For an existing one it
 * only adds the default permissions of apps it has never seen (known_modules), so a new app reaches
 * the built-in roles once and staff edits to apps it already knows are never undone.
 */
export async function ensurePlatformRoleTemplates(tx: Prisma.TransactionClient): Promise<number> {
  await bypass(tx);
  let created = 0;
  const manifests = moduleRegistry.all();
  const moduleOf = moduleMap();
  const allModules = [...new Set(manifests.map((manifest) => manifest.planEntitlement))].sort();
  for (const template of SYSTEM_ROLE_TEMPLATES) {
    const permissions = systemTemplatePermissions(template.slug, manifests);
    const existing = await tx.platformRoleTemplate.findUnique({ where: { slug: template.slug } });
    if (existing) {
      const known = new Set(existing.knownModules);
      // Templates made before known_modules existed: treat every app they already have grants for as known.
      if (known.size === 0) {
        const grants = await tx.platformRoleTemplateGrant.findMany({ where: { templateId: existing.id }, select: { permission: true } });
        for (const grant of grants) {
          const moduleId = moduleOf[grant.permission];
          if (moduleId) known.add(moduleId);
        }
      }
      const fresh = allModules.filter((moduleId) => !known.has(moduleId));
      if (fresh.length === 0 && existing.knownModules.length > 0) continue;
      const add = permissions.filter((permission) => fresh.includes(moduleOf[permission] ?? ""));
      if (add.length > 0) {
        await tx.platformRoleTemplateGrant.createMany({ data: add.map((permission) => ({ templateId: existing.id, permission })), skipDuplicates: true });
      }
      await tx.platformRoleTemplate.update({ where: { id: existing.id }, data: { knownModules: allModules } });
      continue;
    }
    // Upsert, not create: two copies booting at once must not fail one boot on the unique slug.
    const row = await tx.platformRoleTemplate.upsert({
      where: { slug: template.slug },
      create: { slug: template.slug, name: template.name, description: template.description, isSystem: true, knownModules: allModules },
      update: {},
    });
    if (permissions.length > 0) {
      await tx.platformRoleTemplateGrant.createMany({ data: permissions.map((permission) => ({ templateId: row.id, permission })), skipDuplicates: true });
    }
    created += 1;
  }
  return created;
}

export async function loadRoleTemplates(tx?: Prisma.TransactionClient): Promise<RoleTemplateRecord[]> {
  const read = async (client: Prisma.TransactionClient) => {
    const rows = await client.platformRoleTemplate.findMany({ include: { grants: true }, orderBy: { createdAt: "asc" } });
    return rows.map((row) => ({
      id: row.id,
      slug: row.slug,
      name: row.name,
      description: row.description,
      isSystem: row.isSystem,
      permissions: row.grants.map((grant) => grant.permission).sort(),
    }));
  };
  if (tx) {
    await bypass(tx);
    return read(tx);
  }
  return platformTx(read);
}

export type RoleSyncResult = { rolesCreated: number; rolesLinked: number; grantsAdded: number; grantsRemoved: number };

/**
 * Makes one organization's roles follow the templates. Creates missing roles, links an existing
 * built-in role with the same slug (an organization's own custom role is never linked; marking every app where it differs as customized, so linking never
 * changes anyone's access), and copies template changes into apps that are not customized.
 */
export async function syncOrganizationRoleTemplates(
  tx: Prisma.TransactionClient,
  organizationId: string,
  options: { templates?: RoleTemplateRecord[]; templateIds?: readonly string[] } = {},
): Promise<RoleSyncResult> {
  await bypass(tx);
  if (!options.templates) await ensurePlatformRoleTemplates(tx);
  const all = options.templates ?? (await loadRoleTemplates(tx));
  const templates = options.templateIds ? all.filter((template) => options.templateIds!.includes(template.id)) : all;
  const moduleOf = moduleMap();
  const result: RoleSyncResult = { rolesCreated: 0, rolesLinked: 0, grantsAdded: 0, grantsRemoved: 0 };
  for (const template of templates) {
    let role = await tx.role.findUnique({
      where: { organizationId_slug: { organizationId, slug: template.slug } },
      include: { grants: true, appOverrides: true },
    });
    if (!role) {
      const created = await tx.role.create({
        data: { organizationId, slug: template.slug, name: template.name, description: template.description, isSystem: template.isSystem, templateId: template.id },
      });
      if (template.permissions.length > 0) {
        await tx.rolePermission.createMany({
          data: template.permissions.map((permission) => ({ organizationId, roleId: created.id, permission, effect: "ALLOW" as const })),
          skipDuplicates: true,
        });
      }
      result.rolesCreated += 1;
      result.grantsAdded += template.permissions.length;
      continue;
    }
    if (role.templateId && role.templateId !== template.id) continue;
    // A brand- or workspace-limited role is the organization's own, even if its slug matches.
    if (role.brandId || role.workspaceId) continue;
    // So is a role the organization made itself (not a built-in one) that happens to share the slug:
    // it is never linked, renamed or synced. Only built-in roles and roles this sync created follow a template.
    if (!role.templateId && !role.isSystem) continue;
    const allowed = role.grants.filter((grant) => grant.effect === "ALLOW").map((grant) => grant.permission);
    if (!role.templateId) {
      const differing = template.slug === "owner" ? [] : modulesDifferingFromTemplate({ current: allowed, template: template.permissions, moduleOf });
      await tx.role.update({ where: { id: role.id }, data: { templateId: template.id } });
      if (differing.length > 0) {
        await tx.roleAppOverride.createMany({ data: differing.map((moduleId) => ({ organizationId, roleId: role!.id, moduleId })), skipDuplicates: true });
      }
      result.rolesLinked += 1;
      role = { ...role, templateId: template.id, appOverrides: differing.map((moduleId) => ({ organizationId, roleId: role!.id, moduleId, updatedById: null, updatedAt: new Date() })) };
    }
    if (!role.isSystem && (role.name !== template.name || role.description !== template.description)) {
      await tx.role.update({ where: { id: role.id }, data: { name: template.name, description: template.description } });
    }
    if (template.slug === "owner") continue;
    const change = templateRoleChanges({
      current: allowed,
      template: template.permissions,
      overridden: role.appOverrides.map((row) => row.moduleId),
      moduleOf,
    });
    if (change.remove.length > 0) {
      await tx.rolePermission.deleteMany({ where: { roleId: role.id, effect: "ALLOW", permission: { in: change.remove } } });
    }
    if (change.add.length > 0) {
      // An existing DENY row for the same key is kept (skipDuplicates): deny is deliberate.
      await tx.rolePermission.createMany({
        data: change.add.map((permission) => ({ organizationId, roleId: role!.id, permission, effect: "ALLOW" as const })),
        skipDuplicates: true,
      });
    }
    result.grantsAdded += change.add.length;
    result.grantsRemoved += change.remove.length;
  }
  return result;
}

/**
 * Boot step and console sync: every live organization follows the templates, one transaction per
 * organization. One organization failing (e.g. deleted while this runs) rolls back only its own
 * changes and is counted in `failed`; the next boot or console change retries it.
 */
export async function syncRoleTemplatesForAll(
  options: { templateIds?: readonly string[] } = {},
): Promise<RoleSyncResult & { organizations: number; failed: number }> {
  await rawPrisma().$transaction((tx) => ensurePlatformRoleTemplates(tx));
  const templates = await loadRoleTemplates();
  const orgs = await rawPrisma().organization.findMany({ where: { deletedAt: null }, select: { id: true } });
  const total = { rolesCreated: 0, rolesLinked: 0, grantsAdded: 0, grantsRemoved: 0, organizations: orgs.length, failed: 0 };
  for (const org of orgs) {
    try {
      const one = await rawPrisma().$transaction((tx) => syncOrganizationRoleTemplates(tx, org.id, { templates, templateIds: options.templateIds }));
      total.rolesCreated += one.rolesCreated;
      total.rolesLinked += one.rolesLinked;
      total.grantsAdded += one.grantsAdded;
      total.grantsRemoved += one.grantsRemoved;
    } catch (error) {
      total.failed += 1;
      console.error(`[roles] could not sync platform roles into organization ${org.id}:`, error instanceof Error ? error.message : error);
    }
  }
  return total;
}

/**
 * Deletes a platform role. In each organization the role that followed it is deleted when
 * nobody has it, and otherwise kept as that organization's own role (with its current grants).
 */
export async function deletePlatformRoleTemplate(templateId: string): Promise<{ rolesDeleted: number; rolesKept: number } | null> {
  return rawPrisma().$transaction(async (tx) => {
    await bypass(tx);
    const template = await tx.platformRoleTemplate.findUnique({ where: { id: templateId } });
    if (!template || template.isSystem || isSystemRoleTemplateSlug(template.slug)) return null;
    const roles = await tx.role.findMany({ where: { templateId }, include: { _count: { select: { memberships: true } } } });
    let rolesDeleted = 0;
    let rolesKept = 0;
    for (const role of roles) {
      if (role._count.memberships > 0) {
        await tx.role.update({ where: { id: role.id }, data: { templateId: null, isSystem: false } });
        await tx.roleAppOverride.deleteMany({ where: { roleId: role.id } });
        rolesKept += 1;
      } else {
        await tx.exclusion.deleteMany({ where: { organizationId: role.organizationId, roleId: role.id } });
        await tx.role.deleteMany({ where: { id: role.id } });
        rolesDeleted += 1;
      }
    }
    await tx.platformRoleTemplate.delete({ where: { id: templateId } });
    return { rolesDeleted, rolesKept };
  });
}

/**
 * "Reset to platform default" for one role in one organization: forgets the customized apps
 * (all of them, or the ones named) and copies the template back in. Runs on the tenant client.
 * Refuses when the reset would take user/role management from the actor's own role.
 */
export async function resetRoleToTemplate(input: {
  organizationId: string;
  roleId: string;
  moduleIds: readonly string[] | null;
  actorRoleId: string;
}): Promise<{ ok: true; roleName: string; add: string[]; remove: string[] } | { ok: false; message: string }> {
  const db = tenantDb(input.organizationId);
  const role = await db.role.findFirst({ where: { id: input.roleId }, include: { grants: true, appOverrides: true } });
  if (!role || !role.templateId) return { ok: false, message: "That role does not come from the platform." };
  const template = (await loadRoleTemplates()).find((row) => row.id === role.templateId);
  if (!template) return { ok: false, message: "That role does not come from the platform." };
  if (template.slug === "owner") return { ok: false, message: "The Owner role always has every permission." };
  const clearing = new Set(input.moduleIds ?? role.appOverrides.map((row) => row.moduleId));
  const remaining = role.appOverrides.map((row) => row.moduleId).filter((moduleId) => !clearing.has(moduleId));
  const allowed = role.grants.filter((grant) => grant.effect === "ALLOW").map((grant) => grant.permission);
  const change = templateRoleChanges({ current: allowed, template: template.permissions, overridden: remaining, moduleOf: moduleMap() });
  const blocked = roleGrantChangeBlocked({ roleSlug: role.slug, isActorsRole: role.id === input.actorRoleId, remove: change.remove });
  if (blocked) return { ok: false, message: blocked };
  await db.roleAppOverride.deleteMany({ where: { roleId: role.id, moduleId: { in: [...clearing] } } });
  if (change.remove.length > 0) await db.rolePermission.deleteMany({ where: { roleId: role.id, effect: "ALLOW", permission: { in: change.remove } } });
  for (const permission of change.add) {
    const existing = await db.rolePermission.findFirst({ where: { roleId: role.id, permission } });
    if (!existing) await db.rolePermission.create({ data: { organizationId: input.organizationId, roleId: role.id, permission, effect: "ALLOW" } });
  }
  return { ok: true, roleName: role.name, add: change.add, remove: change.remove };
}

// Groups ---------------------------------------------------------------------

export type MemberGroupAccess = {
  organizationGroups: { id: string; name: string; apps: { moduleId: string; level: GroupAppLevel }[] }[];
  platformGroups: { id: string; name: string; apps: { moduleId: string; level: GroupAppLevel }[] }[];
};

/** The groups a member is in for one organization: the organization's own groups and every platform group. */
export async function loadMemberGroups(organizationId: string, userId: string): Promise<MemberGroupAccess> {
  const db = tenantDb(organizationId);
  const [memberships, platform] = await Promise.all([
    db.userGroupMember.findMany({ where: { userId }, select: { groupId: true } }),
    // Every request builds a subject, so this is a batch transaction (one round trip), not an interactive one.
    rawPrisma()
      .$transaction([
        rawPrisma().$executeRaw`SELECT set_config('app.bypass_rls', 'on', true)`,
        rawPrisma().platformUserGroup.findMany({
          where: { members: { some: { userId } } },
          select: { id: true, name: true, apps: { select: { moduleId: true, level: true } } },
          orderBy: { name: "asc" },
        }),
      ])
      .then(([, rows]) => rows),
  ]);
  const groupIds = memberships.map((row) => row.groupId);
  const [groups, apps] =
    groupIds.length === 0
      ? [[], []]
      : await Promise.all([
          db.userGroup.findMany({ where: { id: { in: groupIds } }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
          db.userGroupApp.findMany({ where: { groupId: { in: groupIds } }, select: { groupId: true, moduleId: true, level: true } }),
        ]);
  return {
    organizationGroups: groups.map((group) => ({
      id: group.id,
      name: group.name,
      apps: apps.filter((app) => app.groupId === group.id).map((app) => ({ moduleId: app.moduleId, level: app.level })),
    })),
    platformGroups: platform,
  };
}

/** Allow grants a member gets from all their groups in one organization (highest level per app wins). */
export function memberGroupGrants(groups: MemberGroupAccess): AccessGrant[] {
  const levels = mergeGroupLevels([...groups.organizationGroups, ...groups.platformGroups].flatMap((group) => group.apps));
  return groupAccessGrants({ levels, classified: classifyPermissions(moduleRegistry.all()) });
}
