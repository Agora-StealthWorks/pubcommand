"use server";

import { agentLevelLabel, buildSiteUrl, isAgentEmail, isAgentLevel, isAgentPlatform, isToolEffect, platformFromClientName, defaultAgentName, PLATFORM_LEVELS, type AgentLevel, type CustomAgentAccess, type ToolEffect } from "@pubcommand/core";
import { agentLevelColumns, appendPlatformAudit, createPlatformAgent, rawPrisma, removeAgentMember, tenantDb } from "@pubcommand/db";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { superAdminCtx } from "./platform-access";
import type { NewKeyState } from "./actions";
import { issueAgentToken } from "./data";
import { LevelError, decideAgentLevelRequest, setOrgAgentLevel } from "./levels";
import { mcpSwitchedOff, setPlatformSwitch, switchedOffConsent } from "./kill-switch";
import { checkAuthorizeRequest, issueAuthorizationCode, oauthRedirect, responseIssuer } from "./oauth";
import { requestCarriesAgentPass, rootDomain } from "@/lib/auth";
import { currentRequest } from "@/lib/request";

/** The issuer for this sign-in's answer: the app host's when the request was forwarded from there (via=app). */
async function connectionIssuer(formData: FormData): Promise<string> {
  const request = await currentRequest();
  const appOrigin = new URL(buildSiteUrl({ rootDomain: rootDomain(), requestHost: request.host, site: { kind: "app" }, pathname: "/" })).origin;
  return responseIssuer(formData.get("via"), request.origin, appOrigin);
}
import { restoreNotes } from "./platform-org-tools";

/**
 * Platform agents (admin console → AI Agents MCP). Only an active SUPER_ADMIN with a ready session
 * (2FA when required) can add, change or connect one. Every change is in the platform audit log.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function text(formData: FormData, key: string, max = 300): string {
  return String(formData.get(key) ?? "").trim().slice(0, max);
}

function back(path: string, kind: "error" | "notice", message: string) {
  return `${path}?${kind}=${encodeURIComponent(message)}`;
}

async function requireSuperAdmin() {
  const ctx = await superAdminCtx();
  if (!ctx) redirect("/?error=Only super admins can manage platform AI agents.");
  return ctx;
}

async function platformAgent(consoleOrganizationId: string, agentId: string) {
  if (!UUID.test(agentId)) return null;
  return tenantDb(consoleOrganizationId).aiAgent.findFirst({ where: { id: agentId, scope: "platform", removedAt: null } });
}

/**
 * The platform level a console form picked (`level`: platform_viewer, platform_editor,
 * platform_admin or custom; default Platform Viewer). Custom takes its platform effects from the
 * `effect` checkboxes (read is always on); in an organization it gets View, Edit or Manage from them.
 */
function platformLevelFromForm(formData: FormData): { level: AgentLevel; customAccess: CustomAgentAccess | null } {
  const wanted = String(formData.get("level") ?? "");
  const level: AgentLevel = isAgentLevel(wanted) && PLATFORM_LEVELS.includes(wanted) ? wanted : "platform_viewer";
  if (level !== "custom") return { level, customAccess: null };
  const platform = new Set<ToolEffect>(["read"]);
  for (const value of formData.getAll("effect")) if (isToolEffect(String(value))) platform.add(String(value) as ToolEffect);
  return { level, customAccess: { platform: [...platform] } };
}

export async function createPlatformAgentWithKey(_previous: NewKeyState, formData: FormData): Promise<NewKeyState> {
  const ctx = await superAdminCtx();
  if (!ctx) return { ok: false, error: "Only super admins can add platform agents." };
  if ((await mcpSwitchedOff(ctx.consoleOrganizationId)).off) return { ok: false, error: "The PubCommand MCP is switched off for everyone right now, so new keys cannot be made." };
  const platform = text(formData, "platform", 20);
  if (!isAgentPlatform(platform)) return { ok: false, error: "Choose the AI platform." };
  const me = await rawPrisma().user.findUnique({ where: { id: ctx.userId }, select: { name: true, email: true } });
  const name = text(formData, "name", 80) || `${defaultAgentName(me?.name, ctx.email, platform)} (Platform)`;
  try {
    const created = await createPlatformAgent({
      consoleOrganizationId: ctx.consoleOrganizationId,
      ownerUserId: ctx.userId,
      name,
      platform,
      connection: "key",
      ...platformLevelFromForm(formData),
      actorId: ctx.userId,
    });
    const key = await issueAgentToken({ organizationId: ctx.consoleOrganizationId, agentId: created.agentId, kind: "key", createdById: ctx.userId });
    await appendPlatformAudit({ actorId: ctx.userId, action: "agents.platform_agent.key_created", targetType: "ai_agent", targetId: created.agentId });
    return { ok: true, key, name, agentId: created.agentId };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Could not add the agent." };
  }
}

export async function newPlatformAgentKey(_previous: NewKeyState, formData: FormData): Promise<NewKeyState> {
  const ctx = await superAdminCtx();
  if (!ctx) return { ok: false, error: "Only super admins can manage platform agents." };
  const agent = await platformAgent(ctx.consoleOrganizationId, text(formData, "agentId", 40));
  if (!agent) return { ok: false, error: "That agent no longer exists." };
  if ((await mcpSwitchedOff(ctx.consoleOrganizationId)).off) return { ok: false, error: "The PubCommand MCP is switched off for everyone right now, so new keys cannot be made." };
  const key = await issueAgentToken({ organizationId: ctx.consoleOrganizationId, agentId: agent.id, kind: "key", createdById: ctx.userId });
  await appendPlatformAudit({ actorId: ctx.userId, action: "agents.platform_agent.key_created", targetType: "ai_agent", targetId: agent.id });
  return { ok: true, key, name: agent.name, agentId: agent.id };
}

export async function updatePlatformAgent(formData: FormData) {
  const ctx = await requireSuperAdmin();
  const agent = await platformAgent(ctx.consoleOrganizationId, text(formData, "agentId", 40));
  if (!agent) redirect(back("/agents", "error", "That agent no longer exists."));
  const path = `/agents/${agent.id}`;
  const intent = text(formData, "intent", 20);
  const db = tenantDb(ctx.consoleOrganizationId);
  if (intent === "pause" || intent === "resume") {
    await db.aiAgent.updateMany({ where: { id: agent.id }, data: { pausedAt: intent === "pause" ? new Date() : null } });
    await appendPlatformAudit({ actorId: ctx.userId, action: `agents.platform_agent.${intent === "pause" ? "paused" : "resumed"}`, targetType: "ai_agent", targetId: agent.id });
    redirect(back(path, "notice", intent === "pause" ? "Paused." : "Resumed."));
  }
  if (intent === "revoke") {
    const tokenId = text(formData, "tokenId", 40);
    const clientId = text(formData, "clientId", 80);
    const result = await db.aiAgentToken.updateMany({
      where: clientId ? { agentId: agent.id, clientId, revokedAt: null } : { agentId: agent.id, id: UUID.test(tokenId) ? tokenId : "00000000-0000-0000-0000-000000000000", revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await appendPlatformAudit({ actorId: ctx.userId, action: "agents.platform_agent.token_revoked", targetType: "ai_agent", targetId: agent.id, metadata: { count: result.count } });
    redirect(back(path, "notice", clientId ? "Disconnected." : "Key revoked."));
  }
  if (intent === "remove") {
    if (text(formData, "confirm", 100) !== agent.name) redirect(back(path, "error", "Type the agent's name exactly to remove it."));
    await removeAgentMember({ organizationId: ctx.consoleOrganizationId, agentId: agent.id, actorId: ctx.userId });
    await appendPlatformAudit({ actorId: ctx.userId, action: "agents.platform_agent.removed", targetType: "ai_agent", targetId: agent.id });
    redirect(back("/agents", "notice", `${agent.name} removed.`));
  }
  const name = text(formData, "name", 80).replace(/\s+/g, " ");
  const platform = text(formData, "platform", 20);
  if (!name || !isAgentPlatform(platform)) redirect(back(path, "error", "Give it a name and a platform."));
  let levelColumns: ReturnType<typeof agentLevelColumns>;
  try {
    levelColumns = agentLevelColumns({ scope: "platform", ...platformLevelFromForm(formData) });
  } catch (error) {
    redirect(back(path, "error", error instanceof Error ? error.message : "Choose a platform level."));
  }
  await db.aiAgent.updateMany({ where: { id: agent.id }, data: { name, platform, ...levelColumns } });
  await rawPrisma().user.update({ where: { id: agent.userId }, data: { name } });
  await appendPlatformAudit({ actorId: ctx.userId, action: "agents.platform_agent.updated", targetType: "ai_agent", targetId: agent.id, metadata: { name, platform, from: agent.level, level: levelColumns.level } });
  redirect(back(path, "notice", "Saved."));
}

/**
 * Console → AI Agents MCP → Agents → Emergency off: switch the PubCommand MCP off (or back on) for everyone.
 * Super admins only, never an agent; switching off needs a reason and the confirm box.
 */
export async function setPlatformMcpSwitch(formData: FormData) {
  const ctx = await requireSuperAdmin();
  const off = text(formData, "intent", 5) === "off";
  if (off && text(formData, "confirm", 5) !== "on") redirect(back("/agents", "error", "Tick the box to confirm you want to switch the PubCommand MCP off for everyone."));
  const result = await setPlatformSwitch({ actorUserId: ctx.userId, off, reason: text(formData, "reason", 400), viaAgent: (await requestCarriesAgentPass()) || isAgentEmail(ctx.email) });
  if (!result.ok) redirect(back("/agents", "error", result.error));
  revalidatePath("/agents", "layout");
  redirect(back("/agents", "notice", off ? "The PubCommand MCP is switched off for everyone. Every agent call is refused until you switch it back on." : "The PubCommand MCP is switched back on. Every agent works as before."));
}

// ── OAuth consent on the admin host ─────────────────────────────────────────

function oauthParams(formData: FormData): Record<string, string | undefined> {
  const keys = ["client_id", "redirect_uri", "state", "code_challenge", "code_challenge_method", "response_type"];
  return Object.fromEntries(keys.map((key) => [key, formData.get(key) === null ? undefined : String(formData.get(key)).slice(0, 2000)]));
}

export async function approvePlatformConnection(formData: FormData) {
  const ctx = await requireSuperAdmin();
  const checked = await checkAuthorizeRequest(oauthParams(formData));
  if (!checked.ok) redirect("redirect" in checked ? checked.redirect : back("/agents", "error", checked.show));
  const { request } = checked;
  if ((await mcpSwitchedOff(ctx.consoleOrganizationId)).off) redirect(switchedOffConsent(request, await connectionIssuer(formData)));
  const db = tenantDb(ctx.consoleOrganizationId);
  let agentId = text(formData, "agentId", 40);
  if (agentId && agentId !== "new") {
    const agent = UUID.test(agentId) ? await db.aiAgent.findFirst({ where: { id: agentId, scope: "platform", ownerUserId: ctx.userId, removedAt: null } }) : null;
    if (!agent) redirect(back("/agents", "error", "That agent is not yours or was removed."));
    await db.aiAgent.updateMany({ where: { id: agent.id }, data: { connection: "oauth" } });
  } else {
    const wanted = text(formData, "platform", 20);
    const platform = isAgentPlatform(wanted) ? wanted : platformFromClientName(request.clientName);
    const me = await rawPrisma().user.findUnique({ where: { id: ctx.userId }, select: { name: true } });
    try {
      agentId = (
        await createPlatformAgent({
          consoleOrganizationId: ctx.consoleOrganizationId,
          ownerUserId: ctx.userId,
          name: text(formData, "name", 80) || `${defaultAgentName(me?.name, ctx.email, platform)} (Platform)`,
          platform,
          connection: "oauth",
          ...platformLevelFromForm(formData),
          actorId: ctx.userId,
        })
      ).agentId;
    } catch (error) {
      redirect(back("/agents", "error", error instanceof Error ? error.message : "Could not add the agent."));
    }
  }
  const code = await issueAuthorizationCode({ organizationId: ctx.consoleOrganizationId, agentId, request });
  await appendPlatformAudit({ actorId: ctx.userId, action: "agents.platform_agent.connected", targetType: "ai_agent", targetId: agentId, metadata: { client: request.clientName } });
  redirect(oauthRedirect(request.redirectUri, { code, state: request.state, iss: await connectionIssuer(formData) }));
}

export async function denyPlatformConnection(formData: FormData) {
  await requireSuperAdmin();
  const checked = await checkAuthorizeRequest(oauthParams(formData));
  if (!checked.ok) redirect("redirect" in checked ? checked.redirect : "/agents");
  redirect(oauthRedirect(checked.request.redirectUri, { error: "access_denied", error_description: "The PubCommand staff member declined.", state: checked.request.state, iss: await connectionIssuer(formData) }));
}

/** Admin console → AI Agents MCP → "Notes deleted by AI agents": restore one delete batch. */
export async function restoreAgentDeletedNotes(formData: FormData) {
  const ctx = await requireSuperAdmin();
  const auditId = text(formData, "auditId", 40);
  const row = UUID.test(auditId) ? await rawPrisma().platformAuditLog.findFirst({ where: { id: auditId, action: "agents.notes.deleted" } }) : null;
  const meta = (row?.metadata ?? {}) as { kind?: string; organizationId?: string | null; noteIds?: unknown };
  const noteIds = Array.isArray(meta.noteIds) ? meta.noteIds.filter((id): id is string => typeof id === "string" && UUID.test(id)) : [];
  if (!row || (meta.kind !== "brain" && meta.kind !== "master") || noteIds.length === 0) redirect(back("/agents", "error", "That delete batch was not found."));
  const restored = await restoreNotes({ kind: meta.kind, organizationId: meta.organizationId ?? null, noteIds });
  await appendPlatformAudit({ actorId: ctx.userId, action: "agents.notes.restored_by_staff", targetType: row.targetType, targetId: row.targetId, metadata: { batch: row.id, restored } });
  redirect(back("/agents", "notice", `Restored ${restored} note${restored === 1 ? "" : "s"}.`));
}

// ── Organization agents from the console (super admins) ────────────────────

/** Approve or deny any organization's level request (audited on the platform and organization logs). */
export async function decideOrgLevelRequest(formData: FormData) {
  const ctx = await requireSuperAdmin();
  const organizationId = text(formData, "organizationId", 40);
  const requestId = text(formData, "requestId", 40);
  if (!UUID.test(organizationId) || !UUID.test(requestId)) redirect(back("/agents/requests", "error", "That request was not found."));
  let message: string;
  try {
    const result = await decideAgentLevelRequest({ organizationId, requestId, decision: text(formData, "decision", 10) === "approve" ? "approve" : "deny", actorId: ctx.userId, canManage: true, by: "console" });
    message = result.status === "approved" ? `Approved: now ${agentLevelLabel(result.level)}.` : "Denied.";
  } catch (error) {
    if (error instanceof LevelError) redirect(back("/agents/requests", "error", error.message));
    throw error;
  }
  redirect(back("/agents/requests", "notice", message));
}

/** Change any organization agent's level (org levels only; Custom keeps per-app access set in the organization). */
export async function changeOrgAgentLevel(formData: FormData) {
  const ctx = await requireSuperAdmin();
  const organizationId = text(formData, "organizationId", 40);
  const agentId = text(formData, "agentId", 40);
  const level = text(formData, "level", 20);
  if (!UUID.test(organizationId) || !UUID.test(agentId)) redirect(back("/agents", "error", "That agent was not found."));
  if (level === "custom") redirect(back("/agents", "error", "Custom access is set per app by the organization's admins (AI Agents MCP → the agent → Access)."));
  try {
    await setOrgAgentLevel({ organizationId, agentId, level, actorId: ctx.userId, canManage: true, by: "console" });
  } catch (error) {
    if (error instanceof LevelError) redirect(back("/agents", "error", error.message));
    throw error;
  }
  redirect(back("/agents", "notice", `Level changed to ${agentLevelLabel(level)}.`));
}
