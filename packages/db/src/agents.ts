import {
  agentEffects,
  agentEmail,
  hasFullPlatformAccess,
  isAgentEmail,
  isAgentPlatform,
  levelsForScope,
  parseCustomAccess,
  type AgentLevel,
  type AgentPlatform,
  type CustomAgentAccess,
} from "@pubcommand/core";
import { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { rawPrisma } from "./client";

/**
 * AI Agents. An agent is a member of exactly one organization: its own user row (reserved
 * email domain, no password), an ACTIVE membership with a role, and an ai_agents row naming
 * its owner and platform. Roles, per-app access and exclusions apply to it like to a person.
 * Agents never take a seat (see occupyingSeats in provision.ts).
 */

export type CreatedAgent = { agentId: string; userId: string; roleId: string };

/**
 * The stored level columns for an agent (ai_agents.level, custom_access, access_from_role and the
 * derived allow_admin_actions), checked against its scope. Every save of a level goes through here
 * so allow_admin_actions stays in step (true only when a platform agent's level allows admin changes).
 */
export function agentLevelColumns(input: { scope: "organization" | "platform"; level: AgentLevel; customAccess?: CustomAgentAccess | null }): {
  level: AgentLevel;
  customAccess: CustomAgentAccess | typeof Prisma.DbNull;
  accessFromRole: false;
  allowAdminActions: boolean;
} {
  if (!levelsForScope(input.scope).includes(input.level)) throw new Error("That level is not available for this agent.");
  const custom = input.level === "custom" ? parseCustomAccess(input.customAccess) : null;
  const effects = agentEffects({ level: input.level, scope: input.scope, customAccess: custom });
  return {
    level: input.level,
    customAccess: custom ?? Prisma.DbNull,
    accessFromRole: false,
    allowAdminActions: input.scope === "platform" && effects.includes("admin"),
  };
}

/**
 * Add an agent for `ownerUserId`, an active (human) member of the organization. With `level`
 * (normally "org_viewer") the agent gets that level's access (loadAgentSubject). Without it, the
 * agent keeps the old behaviour: its access comes from its membership role (access_from_role),
 * its owner's role unless `roleId` names another role of the organization.
 */
export async function createAgentMember(input: {
  organizationId: string;
  ownerUserId: string;
  name: string;
  platform: AgentPlatform;
  connection: "oauth" | "key";
  roleId?: string | null;
  level?: AgentLevel;
  customAccess?: CustomAgentAccess | null;
  actorId: string;
}): Promise<CreatedAgent> {
  const levelColumns = input.level ? agentLevelColumns({ scope: "organization", level: input.level, customAccess: input.customAccess }) : null;
  if (!isAgentPlatform(input.platform)) throw new Error("Choose the agent's AI platform.");
  const name = input.name.trim().replace(/\s+/g, " ").slice(0, 80);
  if (!name) throw new Error("Give the agent a name.");
  return rawPrisma().$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.current_org_id', ${input.organizationId}, true)`;
    const owner = await tx.membership.findUnique({
      where: { organizationId_userId: { organizationId: input.organizationId, userId: input.ownerUserId } },
      include: { user: true },
    });
    if (!owner || owner.status !== "ACTIVE" || owner.user.disabledAt || owner.user.deletedAt) throw new Error("The agent's owner must be an active member of this organization.");
    if (isAgentEmail(owner.user.email)) throw new Error("An agent cannot own another agent.");
    let roleId = owner.roleId;
    if (input.roleId) {
      const role = await tx.role.findFirst({ where: { id: input.roleId, organizationId: input.organizationId } });
      if (!role) throw new Error("Choose a role of this organization.");
      roleId = role.id;
    }
    const agentId = randomUUID();
    const user = await tx.user.create({ data: { email: agentEmail(agentId), name, passwordHash: null } });
    await tx.membership.create({ data: { organizationId: input.organizationId, userId: user.id, roleId, status: "ACTIVE" } });
    await tx.aiAgent.create({
      data: {
        id: agentId,
        organizationId: input.organizationId,
        userId: user.id,
        ownerUserId: input.ownerUserId,
        name,
        platform: input.platform,
        connection: input.connection,
        ...(levelColumns ?? { level: "custom", accessFromRole: true }),
        createdById: input.actorId,
      },
    });
    await tx.auditLog.create({
      data: {
        organizationId: input.organizationId,
        actorId: input.actorId,
        action: "agents.agent.created",
        targetType: "ai_agent",
        targetId: agentId,
        metadata: { name, platform: input.platform, owner: input.ownerUserId, connection: input.connection, level: levelColumns?.level ?? "custom (from role)" },
      },
    });
    return { agentId, userId: user.id, roleId };
  });
}

/** Remove an agent: its membership is disabled and every token revoked. Its posts keep their author. */
export async function removeAgentMember(input: { organizationId: string; agentId: string; actorId: string }): Promise<void> {
  await rawPrisma().$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.current_org_id', ${input.organizationId}, true)`;
    const agent = await tx.aiAgent.findFirst({ where: { id: input.agentId, organizationId: input.organizationId } });
    if (!agent || agent.removedAt) throw new Error("That agent no longer exists.");
    const now = new Date();
    await tx.aiAgent.update({ where: { id: agent.id }, data: { removedAt: now } });
    await tx.aiAgentToken.updateMany({ where: { agentId: agent.id, revokedAt: null }, data: { revokedAt: now } });
    await tx.membership.updateMany({ where: { organizationId: input.organizationId, userId: agent.userId }, data: { status: "DISABLED" } });
    await tx.auditLog.create({
      data: { organizationId: input.organizationId, actorId: input.actorId, action: "agents.agent.removed", targetType: "ai_agent", targetId: agent.id, metadata: { name: agent.name } },
    });
  });
}

/**
 * A platform agent: a SUPER_ADMIN's agent on the admin console host. It is stored under the
 * console organization (`consoleOrganizationId`, so its tokens, activity and OAuth codes reuse
 * the agent tables) but gets no membership anywhere. Only an active SUPER_ADMIN can own one,
 * and it stops working if its owner stops being one.
 */
export async function createPlatformAgent(input: {
  consoleOrganizationId: string;
  ownerUserId: string;
  name: string;
  platform: AgentPlatform;
  connection: "oauth" | "key";
  /** platform_viewer | platform_editor | platform_admin | custom. */
  level: AgentLevel;
  customAccess?: CustomAgentAccess | null;
  actorId: string;
}): Promise<{ agentId: string; userId: string }> {
  const levelColumns = agentLevelColumns({ scope: "platform", level: input.level, customAccess: input.customAccess });
  if (!isAgentPlatform(input.platform)) throw new Error("Choose the agent's AI platform.");
  const name = input.name.trim().replace(/\s+/g, " ").slice(0, 80);
  if (!name) throw new Error("Give the agent a name.");
  return rawPrisma().$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.bypass_rls', 'on', true)`;
    const staff = await tx.platformStaff.findUnique({ where: { userId: input.ownerUserId }, include: { user: true } });
    if (!staff || staff.disabledAt || !hasFullPlatformAccess(staff.role) || staff.user.disabledAt || staff.user.deletedAt) throw new Error("Only an active super admin can own a platform agent.");
    const agentId = randomUUID();
    const user = await tx.user.create({ data: { email: agentEmail(agentId), name, passwordHash: null } });
    await tx.aiAgent.create({
      data: {
        id: agentId,
        organizationId: input.consoleOrganizationId,
        userId: user.id,
        ownerUserId: input.ownerUserId,
        name,
        platform: input.platform,
        connection: input.connection,
        scope: "platform",
        ...levelColumns,
        createdById: input.actorId,
      },
    });
    await tx.platformAuditLog.create({
      data: { actorId: input.actorId, action: "agents.platform_agent.created", targetType: "ai_agent", targetId: agentId, metadata: { name, platform: input.platform, level: levelColumns.level } },
    });
    return { agentId, userId: user.id };
  });
}
