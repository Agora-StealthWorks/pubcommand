import { hasFullPlatformAccess } from "@pubcommand/core";
import {
  appendOrgAudit,
  appendPlatformAudit,
  platformTx,
  rawPrisma,
  tenantDb,
} from "@pubcommand/db";
import { CONSOLE_ORG_SLUG } from "@/lib/console-workspace";

/**
 * The emergency off switch for the PubCommand MCP. Two levels:
 *   - platform (super admins, Console → AI Agents MCP → Agents): platform setting `mcp_emergency_off`;
 *   - organization (agents.manage admins, AI Agents MCP → Settings): ai_agent_settings.agents_off_at.
 * The platform switch wins. While either is off every agent call is refused (MCP tools on every host, the page
 * bridge, /agent-api, OAuth token grants, consent approvals, new API keys). Nothing is deleted: switching back
 * on restores every agent, key and connection at once. Both switches are read on every call (no cache), so a
 * flip takes effect on the next request. The console workspace (platform agents) follows the platform switch only.
 */

export const MCP_EMERGENCY_OFF_SETTING = "mcp_emergency_off";
/** The pseudo tool name the MCP route logs for a call refused while switched off (the Advisor counts them). */
export const SWITCHED_OFF_TOOL = "(switched off)";
export const SWITCHED_OFF_STATUS = "switched_off";
export const REASON_MAX = 300;

export type SwitchScope = "platform" | "organization";
export type SwitchState =
  | { off: false }
  | { off: true; scope: SwitchScope; message: string };
export type SwitchDetails = {
  off: boolean;
  reason: string | null;
  byUserId: string | null;
  at: Date | null;
};

const OFF: SwitchDetails = {
  off: false,
  reason: null,
  byUserId: null,
  at: null,
};

export function switchedOffMessage(scope: SwitchScope): string {
  return `The PubCommand MCP is switched off by an administrator (${scope === "platform" ? "platform-wide" : "for this organization"}). Nothing was deleted: it works again as soon as it is switched back on.`;
}

/** Reads the platform setting's value; anything malformed counts as on (never blocks by accident). */
export function parsePlatformSwitch(value: unknown): SwitchDetails {
  const input = (value && typeof value === "object" ? value : {}) as Record<
    string,
    unknown
  >;
  if (input.off !== true) return OFF;
  const at = typeof input.at === "string" ? new Date(input.at) : null;
  return {
    off: true,
    reason:
      typeof input.reason === "string"
        ? input.reason.slice(0, REASON_MAX)
        : null,
    byUserId: typeof input.byUserId === "string" ? input.byUserId : null,
    at: at && !Number.isNaN(at.getTime()) ? at : null,
  };
}

export async function readPlatformSwitch(): Promise<SwitchDetails> {
  const row = await rawPrisma().platformSetting.findUnique({
    where: { key: MCP_EMERGENCY_OFF_SETTING },
  });
  return parsePlatformSwitch(row?.value);
}

export async function readOrgSwitch(
  organizationId: string,
): Promise<SwitchDetails> {
  const row = await tenantDb(organizationId).aiAgentSettings.findFirst({
    select: { agentsOffAt: true, agentsOffById: true, agentsOffReason: true },
  });
  if (!row?.agentsOffAt) return OFF;
  return {
    off: true,
    reason: row.agentsOffReason,
    byUserId: row.agentsOffById,
    at: row.agentsOffAt,
  };
}

/**
 * Is the MCP switched off for agents of this organization (the console workspace for platform agents)?
 * Two single-row reads by key, every call. The organization switch can never be set on the console workspace,
 * so for platform agents only the platform switch counts.
 */
export async function mcpSwitchedOff(
  organizationId: string,
): Promise<SwitchState> {
  if ((await readPlatformSwitch()).off)
    return {
      off: true,
      scope: "platform",
      message: switchedOffMessage("platform"),
    };
  if ((await readOrgSwitch(organizationId)).off)
    return {
      off: true,
      scope: "organization",
      message: switchedOffMessage("organization"),
    };
  return { off: false };
}

export type SwitchResult = { ok: true } | { ok: false; error: string };

const AGENT_REFUSAL =
  "AI agents cannot change the emergency off switch. A person must do it.";

/** Email addresses in a reason (it is kept in the audit logs, which never hold contact details). */
const EMAIL = /[^\s@<>()[\]",;:]+@[^\s@<>()[\]",;:]+\.[^\s@<>()[\]",;:]+/g;

/** A required reason, cleaned: one line, email addresses replaced by "[email]", at most 300 characters. */
export function cleanReason(value: unknown): string {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .replace(EMAIL, "[email]")
    .trim()
    .slice(0, REASON_MAX);
}

async function isActiveSuperAdmin(userId: string): Promise<boolean> {
  const staff = await rawPrisma().platformStaff.findUnique({
    where: { userId },
    include: { user: { select: { disabledAt: true, deletedAt: true } } },
  });
  return Boolean(
    staff &&
    !staff.disabledAt &&
    hasFullPlatformAccess(staff.role) &&
    !staff.user.disabledAt &&
    !staff.user.deletedAt,
  );
}

/**
 * Switch the PubCommand MCP off (or back on) for everyone. Super admins only, never through an agent.
 * The caller has already checked the console session (superAdminCtx); this checks the staff role again.
 */
export async function setPlatformSwitch(input: {
  actorUserId: string;
  off: boolean;
  reason?: string;
  viaAgent: boolean;
}): Promise<SwitchResult> {
  if (input.viaAgent) return { ok: false, error: AGENT_REFUSAL };
  if (!(await isActiveSuperAdmin(input.actorUserId)))
    return {
      ok: false,
      error:
        "Only super admins can switch the PubCommand MCP off or on for everyone.",
    };
  const reason = cleanReason(input.reason);
  if (input.off && !reason)
    return { ok: false, error: "Say why you are switching it off." };
  const before = await readPlatformSwitch();
  const value = input.off
    ? {
        off: true,
        reason,
        byUserId: input.actorUserId,
        at: new Date().toISOString(),
      }
    : { off: false };
  await rawPrisma().platformSetting.upsert({
    where: { key: MCP_EMERGENCY_OFF_SETTING },
    create: {
      key: MCP_EMERGENCY_OFF_SETTING,
      value,
      updatedById: input.actorUserId,
    },
    update: { value, updatedById: input.actorUserId },
  });
  await appendPlatformAudit({
    actorId: input.actorUserId,
    action: input.off ? "agents.mcp.switched_off" : "agents.mcp.switched_on",
    targetType: "platform_setting",
    targetId: MCP_EMERGENCY_OFF_SETTING,
    metadata: input.off
      ? { reason, wasOff: before.off }
      : { wasOff: before.off, offSince: before.at?.toISOString() ?? null },
  });
  return { ok: true };
}

/**
 * Switch the PubCommand MCP off (or back on) for one organization. Admins with agents.manage only (the caller
 * works that out on the server from the person's access), never through an agent, never on the console workspace.
 */
export async function setOrgSwitch(input: {
  organizationId: string;
  actorUserId: string;
  canManage: boolean;
  off: boolean;
  reason?: string;
  viaAgent: boolean;
}): Promise<SwitchResult> {
  if (input.viaAgent) return { ok: false, error: AGENT_REFUSAL };
  if (!input.canManage)
    return {
      ok: false,
      error:
        "Only admins with AI agent management can switch AI agents off or on.",
    };
  const org = await rawPrisma().organization.findFirst({
    where: { id: input.organizationId, deletedAt: null },
    select: { slug: true },
  });
  if (!org || org.slug === CONSOLE_ORG_SLUG)
    return {
      ok: false,
      error: "This organization cannot be switched off here.",
    };
  const reason = cleanReason(input.reason);
  if (input.off && !reason)
    return { ok: false, error: "Say why you are switching AI agents off." };
  const before = await readOrgSwitch(input.organizationId);
  const data = input.off
    ? {
        agentsOffAt: new Date(),
        agentsOffById: input.actorUserId,
        agentsOffReason: reason,
        updatedById: input.actorUserId,
      }
    : {
        agentsOffAt: null,
        agentsOffById: null,
        agentsOffReason: null,
        updatedById: input.actorUserId,
      };
  const db = tenantDb(input.organizationId);
  const updated = await db.aiAgentSettings.updateMany({ where: {}, data });
  if (updated.count === 0) {
    try {
      await db.aiAgentSettings.create({
        data: { organizationId: input.organizationId, ...data },
      });
    } catch (error) {
      // Two admins switching at once: the other request created the row first, so update it instead.
      if ((error as { code?: string } | null)?.code !== "P2002") throw error;
      await db.aiAgentSettings.updateMany({ where: {}, data });
    }
  }
  await appendOrgAudit(input.organizationId, {
    actorId: input.actorUserId,
    action: input.off ? "agents.switched_off" : "agents.switched_on",
    targetType: "ai_agent_settings",
    targetId: input.organizationId,
    metadata: input.off
      ? { reason, wasOff: before.off }
      : { wasOff: before.off, offSince: before.at?.toISOString() ?? null },
  });
  return { ok: true };
}

/**
 * An approval posted while switched off (the page shows no Approve button, but a form can be replayed): the
 * connector gets a standard OAuth error (temporarily_unavailable) instead of a code. `redirectUri` was checked
 * against the client's registration by checkAuthorizeRequest.
 */
export function switchedOffConsent(
  request: { redirectUri: string; state: string | null },
  iss?: string,
): string {
  const url = new URL(request.redirectUri);
  url.searchParams.set("error", "temporarily_unavailable");
  url.searchParams.set(
    "error_description",
    "The PubCommand MCP is switched off by an administrator. Try again later.",
  );
  if (request.state) url.searchParams.set("state", request.state);
  if (iss) url.searchParams.set("iss", iss);
  return url.toString();
}

/**
 * The shared guard of every action that makes a new API key (createAgentWithKey, newAgentKey,
 * createPlatformAgentWithKey, newPlatformAgentKey): the message to show while switched off, or null.
 * Pass the console workspace's id for platform agents.
 */
export async function keyCreationRefusal(
  organizationId: string,
): Promise<string | null> {
  const switched = await mcpSwitchedOff(organizationId);
  if (!switched.off) return null;
  return switched.scope === "platform"
    ? "The PubCommand MCP is switched off for everyone right now, so new keys cannot be made."
    : "AI agents are switched off right now, so new keys cannot be made. Switch them back on in AI Agents MCP → Settings first.";
}

/**
 * The shared guard of every consent approval (approveConnection, approveAppConnection, approvePlatformConnection):
 * while switched off, the address to send the connector back to (temporarily_unavailable, no code); otherwise null.
 */
export async function consentRefusal(
  organizationId: string,
  request: { redirectUri: string; state: string | null },
  iss?: string,
): Promise<string | null> {
  return (await mcpSwitchedOff(organizationId)).off
    ? switchedOffConsent(request, iss)
    : null;
}

/** Refused calls are logged for the MCP Advisor, at most 30 a minute per agent (an agent retrying in a loop writes no more). */
export async function switchedOffLogAllowed(
  organizationId: string,
  agentId: string,
): Promise<boolean> {
  const recent = await tenantDb(organizationId).aiAgentCall.count({
    where: {
      agentId,
      status: SWITCHED_OFF_STATUS,
      createdAt: { gte: new Date(Date.now() - 60_000) },
    },
  });
  return recent < 30;
}

/** Name (or email) of the person who switched it off, for the banners. Read at display time, never copied. */
export async function switchedOffByName(
  userId: string | null,
): Promise<string | null> {
  if (!userId) return null;
  const user = await rawPrisma().user.findUnique({
    where: { id: userId },
    select: { name: true, email: true },
  });
  return user ? user.name || user.email : null;
}

/**
 * Which of these organizations have their own switch off (one query; the platform switch is read separately).
 * For pages that list several organizations at once, such as the app host's consent page.
 */
export async function orgsSwitchedOff(
  organizationIds: string[],
): Promise<Set<string>> {
  if (organizationIds.length === 0) return new Set();
  const rows = await platformTx((tx) =>
    tx.aiAgentSettings.findMany({
      where: {
        organizationId: { in: organizationIds },
        agentsOffAt: { not: null },
      },
      select: { organizationId: true },
    }),
  );
  return new Set(rows.map((row) => row.organizationId));
}

/** Every organization switched off right now (console: MCP Advisor). */
export async function switchedOffOrganizations(): Promise<
  { organizationId: string; name: string; at: Date }[]
> {
  const rows = await platformTx((tx) =>
    tx.aiAgentSettings.findMany({
      where: { agentsOffAt: { not: null } },
      select: { organizationId: true, agentsOffAt: true },
    }),
  );
  if (rows.length === 0) return [];
  const orgs = await rawPrisma().organization.findMany({
    where: {
      id: { in: rows.map((row) => row.organizationId) },
      deletedAt: null,
    },
    select: { id: true, name: true },
  });
  const name = new Map(orgs.map((org) => [org.id, org.name]));
  return rows
    .filter((row) => name.has(row.organizationId) && row.agentsOffAt)
    .map((row) => ({
      organizationId: row.organizationId,
      name: name.get(row.organizationId) ?? "",
      at: row.agentsOffAt as Date,
    }));
}
