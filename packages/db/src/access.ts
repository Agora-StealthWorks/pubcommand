import { classifyPermissions, memberAppAccessRules, type AccessSubject } from "@pubcommand/core";
import { moduleRegistry } from "@pubcommand/modules";
import type { Prisma } from "@prisma/client";
import { entitledFromState, loadEntitlementState, superAdminEntitledFromState } from "./entitlements";
import { loadMemberGroups, memberGroupGrants } from "./role-templates";
import { tenantDb } from "./tenant";

export async function loadAccessSubject(
  organizationId: string,
  userId: string,
  permissionModules: Readonly<Record<string, string>>,
): Promise<AccessSubject | null> {
  const db = tenantDb(organizationId);
  const membership = await db.membership.findFirst({
    where: { userId, status: "ACTIVE" },
    include: { role: { include: { grants: true } } },
  });
  if (!membership) return null;
  const state = await loadEntitlementState(organizationId);
  if (!state || state.deleted) return null;
  const [exclusions, appLevels, groups] = await Promise.all([
    db.exclusion.findMany(),
    db.memberAppAccess.findMany({ where: { userId } }),
    loadMemberGroups(organizationId, userId),
  ]);
  const member = memberAppAccessRules({
    userId,
    levels: Object.fromEntries(appLevels.map((row) => [row.moduleId, row.level])),
    classified: classifyPermissions(moduleRegistry.all()),
  });
  return {
    userId,
    organizationId,
    roleId: membership.roleId,
    membershipBrandId: membership.brandId,
    membershipWorkspaceId: membership.workspaceId,
    grants: [
      ...membership.role.grants.map((grant) => ({
        permission: grant.permission,
        effect: grant.effect === "DENY" ? ("deny" as const) : ("allow" as const),
        brandId: membership.role.brandId,
        workspaceId: membership.role.workspaceId,
        roleId: membership.roleId,
      })),
      // Per-member app access (Settings → Users). Scoped like the member's role.
      ...member.grants.map((grant) => ({ ...grant, brandId: membership.role.brandId, workspaceId: membership.role.workspaceId })),
      // Groups (the organization's own and platform-wide) add app access on top of the role,
      // scoped like the member's role (a brand-limited role keeps group access to that brand).
      // Member exclusions below still beat them, and can() checks entitlement first.
      ...memberGroupGrants(groups).map((grant) => ({ ...grant, brandId: membership.role.brandId, workspaceId: membership.role.workspaceId })),
    ],
    exclusions: [
      ...exclusions.map((exclusion) => ({
        permission: exclusion.permission,
        userId: exclusion.userId,
        roleId: exclusion.roleId,
        brandId: exclusion.brandId,
        workspaceId: exclusion.workspaceId,
      })),
      ...member.exclusions,
    ],
    entitledModuleIds: entitledFromState(state),
    permissionModules,
  };
}

/**
 * Full access for a platform SUPER_ADMIN or ADMIN in any organization, even without a
 * membership. The caller must confirm the user is an active SUPER_ADMIN or ADMIN with a
 * ready session (2FA-verified when 2FA is required). Staff blocks and org module toggles still apply; the plan does not.
 */
export async function loadSuperAdminSubject(
  organizationId: string,
  userId: string,
  permissionModules: Readonly<Record<string, string>>,
): Promise<AccessSubject | null> {
  const state = await loadEntitlementState(organizationId);
  if (!state || state.deleted) return null;
  const roleId = "platform-super-admin";
  return {
    userId,
    organizationId,
    roleId,
    membershipBrandId: null,
    membershipWorkspaceId: null,
    grants: Object.keys(permissionModules).map((permission) => ({
      permission,
      effect: "allow" as const,
      brandId: null,
      workspaceId: null,
      roleId,
    })),
    exclusions: [],
    entitledModuleIds: superAdminEntitledFromState(state, [...new Set(Object.values(permissionModules))]),
    permissionModules,
  };
}

/**
 * What a member with this role would get in the organization (a platform AI agent viewing the
 * app "as" a role): the role's own grants, the organization's exclusions and the plan's apps.
 * No per-member app access or groups (those belong to a person, not to the role). Null when
 * the organization or the role does not exist.
 */
export async function loadRoleSubject(
  organizationId: string,
  userId: string,
  roleSlug: string,
  permissionModules: Readonly<Record<string, string>>,
): Promise<AccessSubject | null> {
  const db = tenantDb(organizationId);
  const role = await db.role.findFirst({ where: { slug: roleSlug }, include: { grants: true } });
  if (!role) return null;
  const state = await loadEntitlementState(organizationId);
  if (!state || state.deleted) return null;
  const exclusions = await db.exclusion.findMany();
  return {
    userId,
    organizationId,
    roleId: role.id,
    membershipBrandId: role.brandId,
    membershipWorkspaceId: role.workspaceId,
    grants: role.grants.map((grant) => ({
      permission: grant.permission,
      effect: grant.effect === "DENY" ? ("deny" as const) : ("allow" as const),
      brandId: role.brandId,
      workspaceId: role.workspaceId,
      roleId: role.id,
    })),
    exclusions: exclusions.map((exclusion) => ({
      permission: exclusion.permission,
      userId: exclusion.userId,
      roleId: exclusion.roleId,
      brandId: exclusion.brandId,
      workspaceId: exclusion.workspaceId,
    })),
    entitledModuleIds: entitledFromState(state),
    permissionModules,
  };
}

export async function appendOrgAudit(
  organizationId: string,
  entry: {
    actorId?: string | null;
    action: string;
    targetType: string;
    targetId?: string | null;
    metadata?: Prisma.InputJsonValue;
  },
): Promise<void> {
  await tenantDb(organizationId).auditLog.create({
    data: {
      organizationId,
      actorId: entry.actorId ?? null,
      action: entry.action,
      targetType: entry.targetType,
      targetId: entry.targetId ?? null,
      metadata: entry.metadata,
    },
  });
}
