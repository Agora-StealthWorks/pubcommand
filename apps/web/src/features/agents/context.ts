import { agentEffects, can, hasFullPlatformAccess, isAgentLevel, parseCustomAccess, type AccessScope, type AccessSubject, type AgentLevel, type CustomAgentAccess, type ToolEffect } from "@pubcommand/core";
import { loadAgentSubject, platformTx, rawPrisma, resolveOrgBySlug, tenantDb } from "@pubcommand/db";
import { moduleRegistry } from "@pubcommand/modules";
import { CONSOLE_ORG_SLUG, ensureConsoleOrganization } from "@/lib/console-workspace";
import { currentRequest } from "@/lib/request";
import { SWITCHED_OFF_STATUS, mcpSwitchedOff } from "./kill-switch";
import { agentAllows } from "./tool-kit";
import { RATE_WINDOW_MS, bearerToken, hashToken, rateAllowed, tokenKind } from "./tokens";

/**
 * The organization an agent works in comes from the host it calls (acme.pubcommand.com/api/mcp),
 * and its token must belong to that same organization: a token of another organization is
 * simply not found. Every read and write then goes through tenantDb(organizationId), and every
 * permission check through the agent's subject, built from its level by loadAgentSubject
 * (packages/db/src/access.ts; agents set up before levels keep their membership role).
 *
 * Platform agents (scope "platform") call the admin console host instead (admin.<root>/api/mcp).
 * They belong to a SUPER_ADMIN, are stored under the console organization, and get the console
 * workspace's apps at their level plus the platform tools (features/agents/platform-tools.ts).
 *
 * The level (packages/core/src/agent-levels.ts) decides which tool effects the agent may use
 * (`effects`, checked once in tools.ts); the subject decides which apps and permissions.
 */
export type AgentContext = {
  /** "platform": a super admin's agent on the admin host. */
  scope: "organization" | "platform";
  /** The agent's level (agent-levels.ts). */
  level: AgentLevel;
  /** The tool effects its level allows (read, write, delete, admin). Use agentAllows(ctx, effect). */
  effects: readonly ToolEffect[];
  /** Custom level only: its stored custom access (cleaned). */
  customAccess?: CustomAgentAccess | null;
  /** Organization agents set up before levels: access kept from their membership role. */
  accessFromRole?: boolean;
  organization: { id: string; slug: string; name: string };
  origin: string;
  host: string;
  agent: { id: string; name: string; platform: string; userId: string; ownerUserId: string };
  tokenId: string;
  subject: AccessSubject;
  brands: { id: string; name: string; slug: string }[];
};

export type AgentAuthFailure = {
  ok: false;
  status: 401 | 403 | 404 | 429 | 503;
  error: string;
  agentId?: string;
  organizationId?: string;
  /** Refused by the emergency off switch (kill-switch.ts). */
  switchedOff?: boolean;
};

/**
 * The organization this host serves (org hosts and custom domains), or null. On the admin
 * console host it is the console organization, which holds the platform agents.
 */
export async function hostOrganization() {
  const request = await currentRequest();
  if (request.site.kind === "admin") {
    await ensureConsoleOrganization();
    const resolved = await resolveOrgBySlug(CONSOLE_ORG_SLUG);
    return resolved && !resolved.redirected ? { resolved, request, platform: true as const } : null;
  }
  if (request.site.kind !== "org") return null;
  const resolved = await resolveOrgBySlug(request.site.slug);
  if (!resolved || resolved.redirected) return null;
  return { resolved, request, platform: false as const };
}

/** A platform agent's owner must still be an active SUPER_ADMIN. */
async function ownerIsSuperAdmin(userId: string): Promise<boolean> {
  const staff = await rawPrisma().platformStaff.findUnique({ where: { userId }, include: { user: { select: { disabledAt: true, deletedAt: true } } } });
  return Boolean(staff && !staff.disabledAt && hasFullPlatformAccess(staff.role) && !staff.user.disabledAt && !staff.user.deletedAt);
}

/** The organization a presented token belongs to (any organization, the console workspace included), or null. */
export async function organizationOfToken(tokenHash: string): Promise<string | null> {
  const row = await platformTx((tx) => tx.aiAgentToken.findFirst({ where: { tokenHash }, select: { organizationId: true } }));
  return row?.organizationId ?? null;
}

/**
 * The one address for every organization (app.<root>/api/mcp, used by the GrokBot plugin and the Claude and
 * ChatGPT connectors): the token names the organization. A token of the console workspace is a platform agent's,
 * so the app host then serves it as the admin host would (the agent's scope is checked against it below).
 */
async function appHostOrganization(organizationId: string) {
  const request = await currentRequest();
  const org = await rawPrisma().organization.findFirst({ where: { id: organizationId, deletedAt: null }, select: { id: true, name: true, slug: true, suspendedAt: true } });
  if (!org) return null;
  return { resolved: { ...org, redirected: false }, request, platform: org.slug === CONSOLE_ORG_SLUG };
}

/** True on hosts that serve the MCP server: organization hosts, the admin host and the app host. */
export async function agentHostOrigin(): Promise<string | null> {
  const request = await currentRequest();
  if (request.site.kind === "app" || request.site.kind === "admin") return request.origin;
  return (await hostOrganization()) ? request.origin : null;
}

export async function authenticateAgent(request: Request): Promise<{ ok: true; ctx: AgentContext } | AgentAuthFailure> {
  const signIn = "Sign in to PubCommand: connect this agent from AI Agents MCP, or send its API key as Authorization: Bearer pca_…";
  const presented = bearerToken(request.headers);
  const kind = presented ? tokenKind(presented) : null;
  const appHost = (await currentRequest()).site.kind === "app";
  let host: Awaited<ReturnType<typeof hostOrganization>>;
  if (appHost) {
    if (!presented || (kind !== "key" && kind !== "access")) return { ok: false, status: 401, error: signIn };
    const organizationId = await organizationOfToken(hashToken(presented));
    host = organizationId ? await appHostOrganization(organizationId) : null;
    if (!host) return { ok: false, status: 401, error: "That token is not valid, expired, or was revoked." };
  } else {
    host = await hostOrganization();
    if (!host) return { ok: false, status: 404, error: "Not found." };
  }
  const { resolved } = host;
  if (resolved.suspendedAt) return { ok: false, status: 403, error: "This organization is suspended." };
  // The emergency off switch (platform-wide, or this organization's): read on every call, before the token check.
  const switched = await mcpSwitchedOff(resolved.id);
  if (switched.off) {
    const known = presented ? await tenantDb(resolved.id).aiAgentToken.findFirst({ where: { tokenHash: hashToken(presented) }, select: { agentId: true } }) : null;
    return { ok: false, status: 503, error: switched.message, switchedOff: true, organizationId: resolved.id, ...(known ? { agentId: known.agentId } : {}) };
  }
  if (!presented || (kind !== "key" && kind !== "access")) return { ok: false, status: 401, error: signIn };
  const db = tenantDb(resolved.id);
  const token = await db.aiAgentToken.findFirst({ where: { tokenHash: hashToken(presented) } });
  if (!token || token.revokedAt || token.kind !== kind || (token.expiresAt && token.expiresAt <= new Date())) {
    return { ok: false, status: 401, error: "That token is not valid, expired, or was revoked." };
  }
  const agent = await db.aiAgent.findFirst({ where: { id: token.agentId } });
  if (!agent || agent.removedAt) return { ok: false, status: 401, error: "This agent was removed." };
  // A platform agent works on the admin host or the app host, an organization agent on its organization's (or the app host).
  if ((agent.scope === "platform") !== host.platform) return { ok: false, status: 401, error: "That token is not valid, expired, or was revoked." };
  if (agent.pausedAt) return { ok: false, status: 403, error: "This agent is paused. Ask an admin to resume it in AI Agents MCP.", agentId: agent.id, organizationId: resolved.id };
  const user = await rawPrisma().user.findUnique({ where: { id: agent.userId }, select: { disabledAt: true, deletedAt: true } });
  if (!user || user.disabledAt || user.deletedAt) return { ok: false, status: 401, error: "This agent's account is turned off." };
  // The owner must still have their access: an agent never outlives its person's.
  if (host.platform) {
    if (!(await ownerIsSuperAdmin(agent.ownerUserId))) return { ok: false, status: 403, error: "This agent's owner is no longer an active super admin.", agentId: agent.id, organizationId: resolved.id };
  } else {
    const owner = await db.membership.findFirst({ where: { userId: agent.ownerUserId, status: "ACTIVE" }, select: { id: true } });
    if (!owner) return { ok: false, status: 403, error: "This agent's owner is no longer an active member.", agentId: agent.id, organizationId: resolved.id };
  }
  // The one choke point: the level (or, for agents set up before levels, the membership role).
  const scope = host.platform ? ("platform" as const) : ("organization" as const);
  const levelRow = { scope, level: agent.level, customAccess: agent.customAccess, accessFromRole: agent.accessFromRole };
  const subject = await loadAgentSubject(resolved.id, { userId: agent.userId, ...levelRow }, moduleRegistry.permissionModules());
  if (!subject) return { ok: false, status: 403, error: "This agent is not an active member of the organization.", agentId: agent.id, organizationId: resolved.id };
  const recent = await db.aiAgentCall.count({ where: { agentId: agent.id, createdAt: { gte: new Date(Date.now() - RATE_WINDOW_MS) }, status: { notIn: ["rate_limited", SWITCHED_OFF_STATUS] } } });
  if (!rateAllowed(recent)) return { ok: false, status: 429, error: "Too many requests. Slow down and try again in a minute.", agentId: agent.id, organizationId: resolved.id };
  const brands = await db.brand.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, slug: true } });
  const now = new Date();
  await db.aiAgentToken.updateMany({ where: { id: token.id }, data: { lastUsedAt: now } });
  await db.aiAgent.updateMany({ where: { id: agent.id }, data: { lastActiveAt: now } });
  return {
    ok: true,
    ctx: {
      scope,
      ...agentLevelFields(levelRow),
      organization: { id: resolved.id, slug: resolved.slug, name: resolved.name },
      origin: host.request.origin,
      host: host.request.host,
      agent: { id: agent.id, name: agent.name, platform: agent.platform, userId: agent.userId, ownerUserId: agent.ownerUserId },
      tokenId: token.id,
      subject,
      brands: subject.membershipBrandId ? brands.filter((brand) => brand.id === subject.membershipBrandId) : brands,
    },
  };
}

/** The level fields of an AgentContext, from an ai_agents row. */
export function agentLevelFields(row: { scope: "organization" | "platform"; level: string; customAccess?: unknown; accessFromRole?: boolean }): Pick<AgentContext, "level" | "effects" | "customAccess" | "accessFromRole"> {
  const level: AgentLevel = isAgentLevel(row.level) ? row.level : "custom";
  const customAccess = level === "custom" ? parseCustomAccess(row.customAccess) : null;
  const accessFromRole = row.scope === "organization" && row.accessFromRole === true;
  const effects = agentEffects({ level, scope: row.scope, customAccess, accessFromRole });
  return { level, effects, customAccess, accessFromRole };
}

export { agentAllows };

/** The brand a tool works in: the one named (id, slug or name), else the agent's only/first brand. */
export function pickBrand(ctx: AgentContext, wanted: unknown): { id: string; name: string; slug: string } | null {
  if (typeof wanted === "string" && wanted.trim()) {
    const w = wanted.trim().toLowerCase();
    return ctx.brands.find((brand) => brand.id === w || brand.slug.toLowerCase() === w || brand.name.toLowerCase() === w) ?? null;
  }
  return ctx.brands[0] ?? null;
}

export function scopeFor(ctx: AgentContext, brandId: string | null): AccessScope {
  return { organizationId: ctx.organization.id, brandId: ctx.subject.membershipBrandId ?? brandId };
}

export function agentCan(ctx: AgentContext, permission: string, brandId: string | null): boolean {
  return can(ctx.subject, permission, scopeFor(ctx, brandId));
}

export async function logAgentCall(entry: {
  organizationId: string;
  agentId: string;
  tool: string;
  status: "ok" | "error" | "denied" | "rate_limited" | typeof SWITCHED_OFF_STATUS;
  targetType?: string | null;
  targetId?: string | null;
  message?: string | null;
  durationMs: number;
}): Promise<void> {
  try {
    await tenantDb(entry.organizationId).aiAgentCall.create({
      data: {
        organizationId: entry.organizationId,
        agentId: entry.agentId,
        tool: entry.tool.slice(0, 80),
        status: entry.status,
        targetType: entry.targetType ?? null,
        targetId: entry.targetId ?? null,
        message: entry.message ? entry.message.slice(0, 500) : null,
        durationMs: Math.max(0, Math.round(entry.durationMs)),
      },
    });
  } catch (error) {
    console.error("[agents] call log failed", error);
  }
}
