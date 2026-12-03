import { agentLevel, agentLevelLabel, can, isAgentLevel, ORG_LEVELS, parseCustomAccess, TOOL_EFFECT_LABELS, TOOL_EFFECTS, type AgentLevel, type CustomAgentAccess } from "@pubcommand/core";
import { agentLevelColumns, appendOrgAudit, appendPlatformAudit, loadAccessSubject, Prisma, tenantDb } from "@pubcommand/db";
import { moduleRegistry } from "@pubcommand/modules";

/**
 * Organization agent levels: who may change them, and level requests (AI Agents MCP).
 *
 *   - Any member adds agents for themselves at Org Viewer.
 *   - The agent's owner may ask for a higher org level (one pending request per agent).
 *   - Org admins (agents.manage) approve or deny requests, or set any org level directly.
 *   - Super admins can do the same from the console (`by: "console"`, audited on both logs).
 *
 * Only ORG_LEVELS ever reach an organization agent; platform levels are refused here and in
 * agentLevelColumns. Callers check the signed-in person; these functions check the rest.
 */

export class LevelError extends Error {}

/** Org levels people can ask for, in order (Custom is set by admins only). */
export const REQUESTABLE_LEVELS: readonly AgentLevel[] = ["org_editor", "org_admin"];
const ORG_RANK: Record<string, number> = { org_viewer: 0, org_editor: 1, org_admin: 2 };

/** Who is deciding: an org admin in the organization, or a super admin in the console. */
export type LevelActor = { actorId: string; canManage: boolean; by?: "org" | "console" };

type AgentRow = { id: string; name: string; scope: string; level: string; accessFromRole: boolean; ownerUserId: string; removedAt: Date | null };

async function orgAgent(organizationId: string, agentId: string): Promise<AgentRow> {
  const agent = await tenantDb(organizationId).aiAgent.findFirst({
    where: { id: agentId, scope: "organization", removedAt: null },
    select: { id: true, name: true, scope: true, level: true, accessFromRole: true, ownerUserId: true, removedAt: true },
  });
  if (!agent) throw new LevelError("That agent no longer exists.");
  return agent;
}

/** Options for a level picker (label and plain description), in the given order. */
export function levelOptions(ids: readonly AgentLevel[]): { id: string; label: string; description: string }[] {
  return ids.map((id) => ({ id, label: agentLevel(id).label, description: agentLevel(id).description }));
}

/** The org levels a new agent can start at (Custom is set afterwards on its Access page). */
export const STARTING_ORG_LEVELS: readonly AgentLevel[] = ORG_LEVELS.filter((level) => level !== "custom");

/** Platform effect switches for a Custom platform agent. */
export const PLATFORM_EFFECT_OPTIONS = TOOL_EFFECTS.map((effect) => ({ id: effect, label: TOOL_EFFECT_LABELS[effect] }));

/** True when this person may manage agents (agents.manage) in the organization: they may pick a level on sign-in screens. */
export async function canManageAgentsIn(organizationId: string, userId: string): Promise<boolean> {
  const subject = await loadAccessSubject(organizationId, userId, moduleRegistry.permissionModules());
  return Boolean(subject && can(subject, "agents.manage", { organizationId, brandId: null }));
}

/** The level a sign-in screen's form asked for: an org admin's pick of Viewer, Editor or Admin, else Org Viewer. */
export function pickedStartingLevel(wanted: string, canManage: boolean): AgentLevel {
  if (canManage && isAgentLevel(wanted) && ORG_LEVELS.includes(wanted) && wanted !== "custom") return wanted;
  return "org_viewer";
}

/** The level an agent shows as: "Custom (kept from role)" for migrated agents. */
export function agentLevelText(agent: { level: string; accessFromRole?: boolean | null }, roleName?: string | null): string {
  if (agent.level === "custom" && agent.accessFromRole) return roleName ? `Custom (kept from role ${roleName})` : "Custom (kept from role)";
  return agentLevelLabel(agent.level);
}

/** The next org level an owner can ask for, or null when nothing higher can be requested. */
export function nextRequestableLevel(agent: { level: string; accessFromRole?: boolean | null }): AgentLevel | null {
  if (agent.level === "custom") return "org_editor";
  const rank = ORG_RANK[agent.level];
  if (rank === undefined) return null;
  return REQUESTABLE_LEVELS.find((level) => ORG_RANK[level]! > rank) ?? null;
}

async function audit(organizationId: string, actor: LevelActor, entry: { action: string; targetType: string; targetId: string; metadata: Prisma.InputJsonValue }) {
  await appendOrgAudit(organizationId, { actorId: actor.actorId, ...entry, metadata: { ...(entry.metadata as object), ...(actor.by === "console" ? { via: "console" } : {}) } });
  if (actor.by === "console") await appendPlatformAudit({ actorId: actor.actorId, ...entry, metadata: { ...(entry.metadata as object), organizationId } });
}

/** The owner asks for a higher org level. One pending request per agent. */
export async function requestAgentLevel(input: { organizationId: string; agentId: string; requestedLevel: string; note?: string | null; actorId: string }) {
  const agent = await orgAgent(input.organizationId, input.agentId);
  if (agent.ownerUserId !== input.actorId) throw new LevelError("Only the agent's owner can ask for more access.");
  if (!isAgentLevel(input.requestedLevel) || !REQUESTABLE_LEVELS.includes(input.requestedLevel)) throw new LevelError("Choose Org Editor or Org Admin.");
  if (agent.level !== "custom" && (ORG_RANK[agent.level] ?? -1) >= ORG_RANK[input.requestedLevel]!) throw new LevelError(`It already has ${agentLevelLabel(agent.level)}.`);
  const db = tenantDb(input.organizationId);
  if (await db.aiAgentLevelRequest.count({ where: { agentId: agent.id, status: "pending" } })) throw new LevelError("A request for this agent is already waiting for an admin.");
  const note = (input.note ?? "").trim().slice(0, 500) || null;
  let created;
  try {
    created = await db.aiAgentLevelRequest.create({
      data: { organizationId: input.organizationId, agentId: agent.id, requestedLevel: input.requestedLevel, note, requestedById: input.actorId },
    });
  } catch (error) {
    // The one-pending index caught a double submit.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new LevelError("A request for this agent is already waiting for an admin.");
    throw error;
  }
  await appendOrgAudit(input.organizationId, {
    actorId: input.actorId,
    action: "agents.level.requested",
    targetType: "ai_agent_level_request",
    targetId: created.id,
    metadata: { agentId: agent.id, from: agent.level, requested: input.requestedLevel },
  });
  return created;
}

/** Set an org agent's level (org admins, or super admins from the console). Closes its pending request. */
export async function setOrgAgentLevel(input: { organizationId: string; agentId: string; level: string; customAccess?: CustomAgentAccess | null } & LevelActor) {
  if (!input.canManage) throw new LevelError("Only admins who manage AI agents can change a level.");
  if (!isAgentLevel(input.level) || !ORG_LEVELS.includes(input.level)) throw new LevelError("Choose an organization level.");
  const agent = await orgAgent(input.organizationId, input.agentId);
  // Organization agents never carry the platform part of custom access.
  const custom = input.level === "custom" ? { apps: parseCustomAccess(input.customAccess).apps ?? {} } : null;
  const columns = agentLevelColumns({ scope: "organization", level: input.level, customAccess: custom });
  const db = tenantDb(input.organizationId);
  await db.aiAgent.updateMany({ where: { id: agent.id }, data: columns });
  const pending = await db.aiAgentLevelRequest.findFirst({ where: { agentId: agent.id, status: "pending" } });
  if (pending) {
    const status = pending.requestedLevel === input.level ? "approved" : "denied";
    await db.aiAgentLevelRequest.updateMany({ where: { id: pending.id, status: "pending" }, data: { status, decidedById: input.actorId, decidedAt: new Date() } });
    await audit(input.organizationId, input, { action: `agents.level.request_${status}`, targetType: "ai_agent_level_request", targetId: pending.id, metadata: { agentId: agent.id, requested: pending.requestedLevel, set: input.level } });
  }
  await audit(input.organizationId, input, {
    action: "agents.level.changed",
    targetType: "ai_agent",
    targetId: agent.id,
    metadata: { from: agent.accessFromRole ? "custom (from role)" : agent.level, to: input.level, ...(custom ? { apps: custom.apps } : {}) },
  });
  return { agentId: agent.id, level: input.level };
}

/** Approve (sets the requested level) or deny a pending request. */
export async function decideAgentLevelRequest(input: { organizationId: string; requestId: string; decision: "approve" | "deny" } & LevelActor) {
  if (!input.canManage) throw new LevelError("Only admins who manage AI agents can decide requests.");
  const db = tenantDb(input.organizationId);
  const request = await db.aiAgentLevelRequest.findFirst({ where: { id: input.requestId } });
  if (!request || request.status !== "pending") throw new LevelError("That request was already decided.");
  if (input.decision === "approve") {
    await setOrgAgentLevel({ organizationId: input.organizationId, agentId: request.agentId, level: request.requestedLevel, actorId: input.actorId, canManage: true, by: input.by });
    return { status: "approved" as const, agentId: request.agentId, level: request.requestedLevel };
  }
  const updated = await db.aiAgentLevelRequest.updateMany({ where: { id: request.id, status: "pending" }, data: { status: "denied", decidedById: input.actorId, decidedAt: new Date() } });
  if (updated.count === 0) throw new LevelError("That request was already decided.");
  await audit(input.organizationId, input, { action: "agents.level.request_denied", targetType: "ai_agent_level_request", targetId: request.id, metadata: { agentId: request.agentId, requested: request.requestedLevel } });
  return { status: "denied" as const, agentId: request.agentId, level: request.requestedLevel };
}
