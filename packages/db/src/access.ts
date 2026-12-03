import {
  AGENT_NEVER_PERMISSIONS,
  agentLevelPermissions,
  classifyPermissions,
  isAgentLevel,
  isPlatformLevel,
  memberAppAccessRules,
  ORG_LEVELS,
  parseCustomAccess,
  type AccessSubject,
  type AgentLevel,
} from "@pubcommand/core";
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

/** What loadAgentSubject needs of an ai_agents row. */
export type AgentAccessInput = {
  userId: string;
  scope: "organization" | "platform" | string;
  level: AgentLevel | string;
  customAccess?: unknown;
  accessFromRole?: boolean;
};

/**
 * THE one place an AI agent's access in an organization is built (MCP tools and the page bridge).
 *
 * - access_from_role (organization agents set up before levels): loadAccessSubject, the agent's
 *   own membership role, per-app access and groups, minus AGENT_NEVER_PERMISSIONS (an agent that
 *   copied an Owner or Admin role still never manages agents, people, roles or domains).
 * - Organization levels (Org Viewer / Editor / Admin, Custom): the agent's own membership must be
 *   active (its brand or workspace limit applies); grants are the level's app permissions over the
 *   organization's entitled apps (agentLevelPermissions: VIEW / EDIT / MANAGE, never agents,
 *   people, roles or domains). The organization's exclusions still apply.
 * - Platform levels (platform agents, in any organization, no membership): Platform Viewer gets
 *   VIEW, Editor EDIT, Admin MANAGE, Custom its platform effects; never the super admin subject.
 *   Apps follow the super admin rule (no plan limit; staff blocks and org switches apply).
 *
 * Null when the organization is gone, or an organization agent has no active membership there.
 */
export async function loadAgentSubject(
  organizationId: string,
  agent: AgentAccessInput,
  permissionModules: Readonly<Record<string, string>>,
): Promise<AccessSubject | null> {
  const platform = agent.scope === "platform";
  if (!platform && agent.accessFromRole) {
    const subject = await loadAccessSubject(organizationId, agent.userId, permissionModules);
    if (!subject) return null;
    const never = new Set(AGENT_NEVER_PERMISSIONS);
    return { ...subject, grants: subject.grants.filter((grant) => !never.has(grant.permission)) };
  }
  const level: AgentLevel = isAgentLevel(agent.level) ? agent.level : "custom";
  // A level never crosses audiences: an organization agent with a platform level reads nothing.
  if (!platform && isPlatformLevel(level)) return null;
  if (platform && ORG_LEVELS.includes(level) && level !== "custom") return null;
  const db = tenantDb(organizationId);
  const membership = platform ? null : await db.membership.findFirst({ where: { userId: agent.userId, status: "ACTIVE" }, select: { brandId: true, workspaceId: true } });
  if (!platform && !membership) return null;
  const state = await loadEntitlementState(organizationId);
  if (!state || state.deleted) return null;
  const entitledModuleIds = platform ? superAdminEntitledFromState(state, [...new Set(Object.values(permissionModules))]) : entitledFromState(state);
  const roleId = `agent-level:${level}`;
  const keys = agentLevelPermissions({
    level,
    scope: platform ? "platform" : "organization",
    customAccess: parseCustomAccess(agent.customAccess),
    classified: classifyPermissions(moduleRegistry.all()),
    moduleIds: entitledModuleIds,
  }).filter((permission) => permission in permissionModules);
  const exclusions = await db.exclusion.findMany();
  return {
    userId: agent.userId,
    organizationId,
    roleId,
    membershipBrandId: membership?.brandId ?? null,
    membershipWorkspaceId: membership?.workspaceId ?? null,
    grants: keys.map((permission) => ({ permission, effect: "allow" as const, brandId: null, workspaceId: null, roleId })),
    exclusions: exclusions.map((exclusion) => ({
      permission: exclusion.permission,
      userId: exclusion.userId,
      roleId: exclusion.roleId,
      brandId: exclusion.brandId,
      workspaceId: exclusion.workspaceId,
    })),
    entitledModuleIds,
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
