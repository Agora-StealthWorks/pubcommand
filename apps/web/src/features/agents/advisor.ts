import { runStructured } from "@pubcommand/ai";
import { agentPlatformLabel, hasFullPlatformAccess, platformFromClientName } from "@pubcommand/core";
import { platformTx, rawPrisma, type Prisma } from "@pubcommand/db";
import { CONSOLE_ORG_SLUG } from "@/lib/console-workspace";
import { SWITCHED_OFF_TOOL, readPlatformSwitch, switchedOffOrganizations } from "./kill-switch";

/**
 * MCP Advisor (Console → AI Models → MCP Advisor): how the AI Agents MCP server is doing, worked out from
 * the agent call log (ai_agent_calls), agents, keys and connectors. The facts are deterministic (no AI);
 * "Ask the advisor" then has the AI turn them into a short, prioritized to-do list (runMcpAdvisor).
 * Console only: never shown to organizations.
 */

export type AdvisorSeverity = "high" | "medium" | "low" | "info";
export type AdvisorArea = "switch" | "overview" | "errors" | "permissions" | "rate_limits" | "speed" | "keys" | "agents" | "connections" | "tools" | "requests";
export type AdvisorFinding = {
  severity: AdvisorSeverity;
  area: AdvisorArea;
  finding: string;
  /** What to do about it, in plain words. Null for information only. */
  fix: string | null;
  /** The numbers behind it. */
  evidence: Record<string, number | string>;
};

export type AdvisorToolStat = { tool: string; calls: number; errors: number; denied: number; rateLimited: number; avgMs: number; maxMs: number; topMessages: string[] };
export type AdvisorAgentStat = { agentId: string; name: string; organization: string; scope: string; platform: string; calls: number; errors: number; denied: number; rateLimited: number; deniedTools: string[] };
export type AdvisorFacts = {
  generatedAt: string;
  periodDays: number;
  from: string;
  totals: { calls: number; ok: number; errors: number; denied: number; rateLimited: number; activeAgents: number; agents: number; errorRate: number };
  tools: AdvisorToolStat[];
  agents: AdvisorAgentStat[];
  connections: { platform: string; label: string; agents: number; connectors: number }[];
  apiKeys: number;
  unusedTools: string[];
  pendingLevelRequests: number;
  /** Calls refused by the emergency off switch in the period (not counted in the totals). */
  refusedWhileOff: number;
  findings: AdvisorFinding[];
};

/** Everything the findings are worked out from (loaded by loadAdvisorInput; tests build it by hand). */
export type AdvisorInput = {
  days: number;
  now: Date;
  /** Calls grouped by agent, tool and status. */
  calls: { agentId: string; tool: string; status: string; count: number; avgMs: number; maxMs: number }[];
  /** The most common error and denial messages, by tool. */
  messages: { tool: string; status: string; message: string; count: number }[];
  agents: {
    id: string;
    name: string;
    scope: string;
    organization: string;
    platform: string;
    connection: string;
    pausedAt: Date | null;
    lastActiveAt: Date | null;
    createdAt: Date;
    /** False when sign-in is refused: the owner left (or is no longer a super admin) or the agent's account is off. */
    canSignIn: boolean;
  }[];
  /** Live API keys (not revoked) of agents that are not removed. */
  keys: { agentId: string; prefix: string; createdAt: Date; lastUsedAt: Date | null }[];
  /** OAuth connectors (dynamic client registration) and how many agents hold a live sign-in through each. */
  oauthClients: { id: string; name: string; createdAt: Date; lastUsedAt: Date | null; liveAgents: number }[];
  /** Every tool name the MCP server offers. */
  toolNames: string[];
  pendingLevelRequests: number;
  /** The emergency off switch right now: platform-wide, and the organizations whose own switch is off. */
  switchedOff?: { platform: boolean; organizations: string[] };
};

export const ADVISOR_PERIODS = [7, 30] as const;
export type AdvisorPeriod = (typeof ADVISOR_PERIODS)[number];
export const pickAdvisorDays = (value: unknown): AdvisorPeriod => (String(value) === "30" ? 30 : 7);

const DAY = 86_400_000;
/** The pseudo tool name the MCP route logs for a refused (rate-limited) request. */
export const RATE_LIMITED_TOOL = "(rate limited)";
const ORDER: Record<AdvisorSeverity, number> = { high: 0, medium: 1, low: 2, info: 3 };

/** Level requests (Org Viewer → Org Editor…) still waiting for an org admin. */
export async function pendingLevelRequests(): Promise<number> {
  return platformTx((tx) => tx.aiAgentLevelRequest.count({ where: { status: "pending" } }));
}

/** Error messages can quote what the agent sent: hide email addresses and cut them short. */
export function cleanMessage(message: string): string {
  return message
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "[email]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160);
}

const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0);
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const list = (items: string[], max = 8) => `${items.slice(0, max).join(", ")}${items.length > max ? `, and ${items.length - max} more` : ""}`;

/** Works the facts and findings out of the loaded data. Pure: the same input always gives the same findings. */
export function buildAdvisorFacts(input: AdvisorInput): AdvisorFacts {
  const { now, days } = input;
  const findings: AdvisorFinding[] = [];
  const add = (severity: AdvisorSeverity, area: AdvisorArea, finding: string, fix: string | null, evidence: Record<string, number | string> = {}) =>
    findings.push({ severity, area, finding, fix, evidence });
  const agentById = new Map(input.agents.map((agent) => [agent.id, agent]));
  const agentLabel = (id: string) => {
    const agent = agentById.get(id);
    return agent ? `${agent.name} (${agent.organization})` : "a removed agent";
  };

  // ── Totals, by tool and by agent ──────────────────────────────────────────
  const totals = { calls: 0, ok: 0, errors: 0, denied: 0, rateLimited: 0 };
  const tools = new Map<string, AdvisorToolStat & { msSum: number; timed: number }>();
  const agents = new Map<string, AdvisorAgentStat & { deniedBy: Map<string, number> }>();
  let refusedWhileOff = 0;
  for (const row of input.calls) {
    // Refused by the emergency off switch: counted on their own, never as errors or refusals for access.
    if (row.tool === SWITCHED_OFF_TOOL) {
      refusedWhileOff += row.count;
      continue;
    }
    totals.calls += row.count;
    if (row.status === "ok") totals.ok += row.count;
    else if (row.status === "denied") totals.denied += row.count;
    else if (row.status === "rate_limited") totals.rateLimited += row.count;
    else totals.errors += row.count;

    const known = agentById.get(row.agentId);
    const agent =
      agents.get(row.agentId) ??
      { agentId: row.agentId, name: known?.name ?? "Removed agent", organization: known?.organization ?? "—", scope: known?.scope ?? "—", platform: known ? agentPlatformLabel(known.platform) : "—", calls: 0, errors: 0, denied: 0, rateLimited: 0, deniedTools: [], deniedBy: new Map<string, number>() };
    agent.calls += row.count;
    if (row.status === "error") agent.errors += row.count;
    if (row.status === "denied") {
      agent.denied += row.count;
      agent.deniedBy.set(row.tool, (agent.deniedBy.get(row.tool) ?? 0) + row.count);
    }
    if (row.status === "rate_limited") agent.rateLimited += row.count;
    agents.set(row.agentId, agent);

    if (row.tool === RATE_LIMITED_TOOL) continue;
    const tool = tools.get(row.tool) ?? { tool: row.tool, calls: 0, errors: 0, denied: 0, rateLimited: 0, avgMs: 0, maxMs: 0, topMessages: [], msSum: 0, timed: 0 };
    tool.calls += row.count;
    if (row.status === "error") tool.errors += row.count;
    if (row.status === "denied") tool.denied += row.count;
    if (row.status === "rate_limited") tool.rateLimited += row.count;
    tool.msSum += row.avgMs * row.count;
    tool.timed += row.count;
    tool.maxMs = Math.max(tool.maxMs, row.maxMs);
    tools.set(row.tool, tool);
  }
  const messagesByTool = new Map<string, string[]>();
  for (const row of [...input.messages].sort((a, b) => b.count - a.count)) {
    const mine = messagesByTool.get(row.tool) ?? [];
    const text = `${cleanMessage(row.message)} (×${row.count})`;
    if (mine.length < 2) mine.push(text);
    messagesByTool.set(row.tool, mine);
  }
  const toolStats: AdvisorToolStat[] = [...tools.values()]
    .map(({ msSum, timed, ...tool }) => ({ ...tool, avgMs: timed ? Math.round(msSum / timed) : 0, topMessages: messagesByTool.get(tool.tool) ?? [] }))
    .sort((a, b) => b.calls - a.calls || a.tool.localeCompare(b.tool));
  const agentStats: AdvisorAgentStat[] = [...agents.values()]
    .map(({ deniedBy, ...agent }) => ({ ...agent, deniedTools: [...deniedBy.entries()].sort((a, b) => b[1] - a[1]).map(([tool]) => tool).slice(0, 5) }))
    .sort((a, b) => b.calls - a.calls || a.name.localeCompare(b.name));

  const live = input.agents.filter((agent) => !agent.pausedAt);
  const activeAgents = agentStats.filter((agent) => agent.calls > 0 && agentById.has(agent.agentId)).length;
  const errorRate = pct(totals.errors, totals.calls);

  // ── The emergency off switch ──────────────────────────────────────────────
  const offOrgs = input.switchedOff?.organizations ?? [];
  const refusedNote = refusedWhileOff ? ` ${plural(refusedWhileOff, "call")} refused while off in the last ${days} days.` : "";
  if (input.switchedOff?.platform)
    add("high", "switch", `The PubCommand MCP is switched off for everyone: every agent call is refused.${refusedNote}`, "Switch it back on in AI Agents MCP → Agents once the problem is fixed. Nothing was deleted.", { refused_while_off: refusedWhileOff });
  else if (offOrgs.length)
    add("high", "switch", `AI agents are switched off by their own admins in ${list(offOrgs)}.${refusedNote}`, "Their admins switch them back on in AI Agents MCP → Settings. Ask them why if it lasts.", { organizations: offOrgs.length, refused_while_off: refusedWhileOff });
  else if (refusedWhileOff)
    add("info", "switch", `${plural(refusedWhileOff, "call")} refused while AI agents were switched off in the last ${days} days. Everything is on now.`, null, { refused_while_off: refusedWhileOff });

  // ── Overview ──────────────────────────────────────────────────────────────
  if (totals.calls === 0) {
    add("info", "overview", `No agent calls in the last ${days} days.`, input.agents.length ? "Check that the agents' connectors still work: open AI Agents MCP and look at Last active." : null, { agents: input.agents.length });
  } else {
    add(
      "info",
      "overview",
      `${plural(totals.calls, "call")} by ${plural(activeAgents, "agent")} in the last ${days} days: ${errorRate}% errors, ${pct(totals.denied, totals.calls)}% refused for access, ${pct(totals.rateLimited, totals.calls)}% rate-limited.`,
      null,
      { calls: totals.calls, errors: totals.errors, denied: totals.denied, rate_limited: totals.rateLimited, active_agents: activeAgents },
    );
    if (totals.calls >= 20 && errorRate >= 10)
      add(errorRate >= 25 ? "high" : "medium", "errors", `${errorRate}% of all agent calls failed with an error.`, "Start with the tools listed below with the most errors.", { calls: totals.calls, errors: totals.errors, error_rate_pct: errorRate });
  }

  // ── Errors and refusals by tool ───────────────────────────────────────────
  for (const tool of toolStats) {
    const rate = pct(tool.errors, tool.calls);
    if (tool.calls >= 5 && rate >= 20) {
      add(
        rate >= 50 ? "high" : "medium",
        "errors",
        `The tool ${tool.tool} failed on ${rate}% of its calls (${tool.errors} of ${tool.calls}).${tool.topMessages.length ? ` Most common: ${tool.topMessages.join("; ")}` : ""}`,
        "Read the messages: when agents send the wrong input, make the tool's description and input rules clearer; when the tool itself breaks, fix it.",
        { tool: tool.tool, calls: tool.calls, errors: tool.errors, error_rate_pct: rate },
      );
    }
    const refused = pct(tool.denied, tool.calls);
    if (tool.denied >= 5 && refused >= 30) {
      add(
        "medium",
        "permissions",
        `Agents keep calling ${tool.tool} without the access it needs (${tool.denied} of ${tool.calls} calls refused).`,
        "Say in the tool's description what access it needs, or give the agents that need it a higher level.",
        { tool: tool.tool, calls: tool.calls, denied: tool.denied },
      );
    }
  }

  // ── Per agent: errors, "needs permission" refusals, rate limits ───────────
  for (const agent of agentStats) {
    const label = `${agent.name} (${agent.organization})`;
    const rate = pct(agent.errors, agent.calls);
    if (agent.calls >= 10 && rate >= 25)
      add("medium", "errors", `${label} hit errors on ${rate}% of its calls (${agent.errors} of ${agent.calls}).`, "Look at its recent calls in AI Agents MCP: it may be using a tool the wrong way or an old connector.", { agent: label, calls: agent.calls, errors: agent.errors });
    if (agent.denied >= 3)
      add(
        agent.denied >= 15 ? "high" : "medium",
        "permissions",
        `${label} was refused ${plural(agent.denied, "time")} for lack of access${agent.deniedTools.length ? `, mostly on ${list(agent.deniedTools, 3)}` : ""}.`,
        "If it should do this work, raise its level (or have its owner request one in AI Agents MCP). If not, tell its owner so the agent stops trying.",
        { agent: label, denied: agent.denied, calls: agent.calls },
      );
    if (agent.rateLimited > 0)
      add(
        agent.rateLimited >= 10 ? "medium" : "low",
        "rate_limits",
        `${label} was rate-limited ${plural(agent.rateLimited, "time")}.`,
        "It is calling too fast (often a loop). Ask its owner to have it batch work and use larger list limits.",
        { agent: label, rate_limited: agent.rateLimited },
      );
  }

  // ── Slow tools ────────────────────────────────────────────────────────────
  for (const tool of toolStats) {
    if (tool.calls >= 3 && tool.avgMs >= 5000)
      add("medium", "speed", `The tool ${tool.tool} is slow: ${(tool.avgMs / 1000).toFixed(1)} s on average over ${plural(tool.calls, "call")}.`, "Check what it loads: add a limit or an index, or cache the slow part.", { tool: tool.tool, calls: tool.calls, avg_ms: tool.avgMs, max_ms: tool.maxMs });
    else if (tool.maxMs >= 20_000)
      add("low", "speed", `The tool ${tool.tool} once took ${(tool.maxMs / 1000).toFixed(0)} s.`, "Usually fine once; watch it if it repeats.", { tool: tool.tool, calls: tool.calls, avg_ms: tool.avgMs, max_ms: tool.maxMs });
  }

  // ── Agents that cannot sign in, idle and long-paused agents ───────────────
  const refused = live.filter((agent) => !agent.canSignIn);
  if (refused.length)
    add(
      "medium",
      "agents",
      `${plural(refused.length, "agent")} will be refused at sign-in because the owner left (or is no longer a super admin) or the agent's account is off: ${list(refused.map((agent) => `${agent.name} (${agent.organization})`))}.`,
      "Remove them in AI Agents MCP, or have a current member set up a new agent.",
      { agents: refused.length },
    );
  const idle = live.filter((agent) => agent.canSignIn && (agent.lastActiveAt ? now.getTime() - agent.lastActiveAt.getTime() > 30 * DAY : now.getTime() - agent.createdAt.getTime() > 14 * DAY));
  if (idle.length)
    add("low", "agents", `${plural(idle.length, "agent")} unused for 30 days or more (or never used): ${list(idle.map((agent) => `${agent.name} (${agent.organization})`))}.`, "Pause or remove the ones nobody needs: fewer live agents means fewer keys to leak.", { agents: idle.length });
  const longPaused = input.agents.filter((agent) => agent.pausedAt && now.getTime() - agent.pausedAt.getTime() > 30 * DAY);
  if (longPaused.length)
    add("low", "agents", `${plural(longPaused.length, "agent")} paused for more than 30 days: ${list(longPaused.map((agent) => `${agent.name} (${agent.organization})`))}.`, "Remove them if they are no longer needed.", { agents: longPaused.length });

  // ── Keys and connectors ───────────────────────────────────────────────────
  const oldKeys = input.keys.filter((key) => (key.lastUsedAt ? now.getTime() - key.lastUsedAt.getTime() > 30 * DAY : now.getTime() - key.createdAt.getTime() > 30 * DAY));
  if (oldKeys.length)
    add("low", "keys", `${plural(oldKeys.length, "API key")} not used for 30 days or more: ${list(oldKeys.map((key) => `${key.prefix}… of ${agentLabel(key.agentId)}`), 6)}.`, "Revoke them in AI Agents MCP → the agent → Keys. A new key takes a minute to make.", { keys: oldKeys.length });
  const neverUsed = input.oauthClients.filter((client) => !client.lastUsedAt && now.getTime() - client.createdAt.getTime() > 7 * DAY);
  if (neverUsed.length)
    add("info", "connections", `${plural(neverUsed.length, "connector registration")} never finished signing in (${list(neverUsed.map((client) => client.name), 5)}).`, "Usually a cancelled connection; nothing to do unless someone says they cannot connect.", { connectors: neverUsed.length });

  const byPlatform = new Map<string, { agents: number; connectors: number }>();
  for (const agent of live) {
    const key = platformKey(agent.platform);
    byPlatform.set(key, { agents: (byPlatform.get(key)?.agents ?? 0) + 1, connectors: byPlatform.get(key)?.connectors ?? 0 });
  }
  for (const client of input.oauthClients) {
    if (!client.liveAgents) continue;
    const key = platformFromClientName(client.name);
    byPlatform.set(key, { agents: byPlatform.get(key)?.agents ?? 0, connectors: (byPlatform.get(key)?.connectors ?? 0) + 1 });
  }
  const connections = [...byPlatform.entries()].map(([platform, counts]) => ({ platform, label: agentPlatformLabel(platform), ...counts })).sort((a, b) => b.agents - a.agents || a.label.localeCompare(b.label));
  if (connections.length)
    add("info", "connections", `Live agents by client: ${connections.map((row) => `${row.label} ${row.agents}${row.connectors ? ` (${plural(row.connectors, "signed-in connector")})` : ""}`).join(", ")}; ${plural(input.keys.length, "API key")} in use.`, null, {
      api_keys: input.keys.length,
      ...Object.fromEntries(connections.map((row) => [row.label, row.agents])),
    });

  // ── Tools never used, pending level requests ──────────────────────────────
  const used = new Set(input.calls.map((row) => row.tool));
  const unusedTools = [...new Set(input.toolNames)].filter((name) => !used.has(name)).sort();
  if (totals.calls > 0 && unusedTools.length)
    add("info", "tools", `${plural(unusedTools.length, "tool")} of ${input.toolNames.length} were not called in the last ${days} days: ${list(unusedTools, 12)}.`, "Normal for rarely needed tools. A tool unused for months may need a clearer description, or may not be needed.", { unused: unusedTools.length, tools: input.toolNames.length });
  if (input.pendingLevelRequests > 0)
    add("medium", "requests", `${plural(input.pendingLevelRequests, "agent level request")} waiting for a decision.`, "Approve or deny them in AI Agents MCP.", { pending: input.pendingLevelRequests });

  findings.sort((a, b) => ORDER[a.severity] - ORDER[b.severity]);
  return {
    generatedAt: now.toISOString(),
    periodDays: days,
    from: new Date(now.getTime() - days * DAY).toISOString(),
    totals: { ...totals, activeAgents, agents: input.agents.length, errorRate },
    tools: toolStats.slice(0, 40),
    agents: agentStats.slice(0, 40),
    connections,
    apiKeys: input.keys.length,
    unusedTools,
    pendingLevelRequests: input.pendingLevelRequests,
    refusedWhileOff,
    findings,
  };
}

function platformKey(platform: string): string {
  return ["claude", "openai", "cursor", "grok"].includes(platform) ? platform : "other";
}

/** Reads the agent call log, agents, keys and connectors (console only: across every organization). */
export async function loadAdvisorInput(options: { days: number; organizationId?: string; toolNames?: string[]; now?: Date }): Promise<AdvisorInput> {
  const now = options.now ?? new Date();
  const since = new Date(now.getTime() - options.days * DAY);
  const org = options.organizationId ? { organizationId: options.organizationId } : {};
  const [calls, messages, agents, keys, refreshTokens, clients] = await platformTx((tx) =>
    Promise.all([
      tx.aiAgentCall.groupBy({ by: ["agentId", "tool", "status"], where: { createdAt: { gte: since }, ...org }, _count: { _all: true }, _avg: { durationMs: true }, _max: { durationMs: true } }),
      tx.aiAgentCall.groupBy({
        by: ["tool", "status", "message"],
        where: { createdAt: { gte: since }, status: { in: ["error", "denied"] }, message: { not: null }, ...org },
        _count: { _all: true },
        orderBy: { _count: { tool: "desc" } },
        take: 300,
      }),
      tx.aiAgent.findMany({ where: { removedAt: null, ...org }, select: { id: true, name: true, scope: true, organizationId: true, platform: true, connection: true, pausedAt: true, lastActiveAt: true, createdAt: true, ownerUserId: true, userId: true } }),
      tx.aiAgentToken.findMany({ where: { kind: "key", revokedAt: null, agent: { removedAt: null }, ...org }, select: { agentId: true, prefix: true, createdAt: true, lastUsedAt: true } }),
      tx.aiAgentToken.findMany({ where: { kind: "refresh", revokedAt: null, clientId: { not: null }, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }], agent: { removedAt: null }, ...org }, select: { agentId: true, clientId: true } }),
      tx.agentOauthClient.findMany({ select: { id: true, name: true, createdAt: true, lastUsedAt: true } }),
    ]),
  );
  const db = rawPrisma();
  const orgIds = [...new Set(agents.map((agent) => agent.organizationId))];
  const [orgs, memberships, staff, users] = await Promise.all([
    db.organization.findMany({ where: { id: { in: orgIds } }, select: { id: true, name: true, slug: true } }),
    platformTx((tx) =>
      tx.membership.findMany({
        where: { status: "ACTIVE", OR: agents.filter((agent) => agent.scope !== "platform").map((agent) => ({ organizationId: agent.organizationId, userId: agent.ownerUserId })) },
        select: { organizationId: true, userId: true },
      }),
    ),
    db.platformStaff.findMany({ where: { userId: { in: agents.filter((agent) => agent.scope === "platform").map((agent) => agent.ownerUserId) } }, select: { userId: true, role: true, disabledAt: true, user: { select: { disabledAt: true, deletedAt: true } } } }),
    db.user.findMany({ where: { id: { in: agents.map((agent) => agent.userId) } }, select: { id: true, disabledAt: true, deletedAt: true } }),
  ]);
  const orgName = new Map(orgs.map((item) => [item.id, item.slug === CONSOLE_ORG_SLUG ? "Platform" : item.name]));
  const member = new Set(memberships.map((row) => `${row.organizationId}:${row.userId}`));
  const superAdmins = new Set(staff.filter((row) => !row.disabledAt && hasFullPlatformAccess(row.role) && !row.user.disabledAt && !row.user.deletedAt).map((row) => row.userId));
  const userOn = new Set(users.filter((row) => !row.disabledAt && !row.deletedAt).map((row) => row.id));
  const liveByClient = new Map<string, Set<string>>();
  for (const token of refreshTokens) {
    if (!token.clientId) continue;
    const set = liveByClient.get(token.clientId) ?? new Set<string>();
    set.add(token.agentId);
    liveByClient.set(token.clientId, set);
  }
  // Scoped to one organization (tests, a tool filter): only connectors that organization's agents hold.
  const scopedClients = options.organizationId ? clients.filter((client) => liveByClient.has(client.id)) : clients;
  return {
    days: options.days,
    now,
    calls: calls.map((row) => ({ agentId: row.agentId, tool: row.tool, status: row.status, count: row._count._all, avgMs: Math.round(row._avg.durationMs ?? 0), maxMs: row._max.durationMs ?? 0 })),
    messages: messages.map((row) => ({ tool: row.tool, status: row.status, message: row.message ?? "", count: row._count._all })),
    agents: agents.map((agent) => ({
      id: agent.id,
      name: agent.name,
      scope: agent.scope,
      organization: agent.scope === "platform" ? "Platform" : (orgName.get(agent.organizationId) ?? "Unknown organization"),
      platform: agent.platform,
      connection: agent.connection,
      pausedAt: agent.pausedAt,
      lastActiveAt: agent.lastActiveAt,
      createdAt: agent.createdAt,
      canSignIn: userOn.has(agent.userId) && (agent.scope === "platform" ? superAdmins.has(agent.ownerUserId) : member.has(`${agent.organizationId}:${agent.ownerUserId}`)),
    })),
    keys,
    oauthClients: scopedClients.map((client) => ({ ...client, liveAgents: liveByClient.get(client.id)?.size ?? 0 })),
    toolNames: options.toolNames ?? (await import("./tools")).allTools().map((tool) => tool.name),
    pendingLevelRequests: await pendingLevelRequests(),
    switchedOff: {
      platform: (await readPlatformSwitch()).off,
      organizations: (await switchedOffOrganizations()).filter((org) => !options.organizationId || org.organizationId === options.organizationId).map((org) => org.name),
    },
  };
}

/** The Advisor's facts for the last 7 or 30 days. */
export async function advisorFacts(options: { days: number; organizationId?: string; toolNames?: string[]; now?: Date }): Promise<AdvisorFacts> {
  return buildAdvisorFacts(await loadAdvisorInput(options));
}

// ── "Ask the advisor": the AI's advice on top of the facts ────────────────────

export type AdvisorAction = { priority: "high" | "medium" | "low"; title: string; why: string; how: string };
export type AdvisorAdvice = { summary: string; actions: AdvisorAction[]; risks: string[]; /** True when the AI was not available and the advice was made from the findings. */ fallback?: boolean };

export const ADVISOR_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    summary: { type: "string" },
    actions: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: { priority: { type: "string", enum: ["high", "medium", "low"] }, title: { type: "string" }, why: { type: "string" }, how: { type: "string" } },
        required: ["priority", "title", "why", "how"],
      },
    },
    risks: { type: "array", items: { type: "string" } },
  },
  required: ["summary", "actions", "risks"],
} as const;

export const ADVISOR_SYSTEM = `You advise the super admins of PubCommand on its AI Agents MCP server: the tools that AI agents (Claude, ChatGPT, GrokBot, others) call to work in organizations and the admin console.
You get facts worked out from the agent call log: totals, the busiest tools and agents, error and refusal rates, slow tools, idle agents, unused keys and connectors, and findings with a severity.
Write for a busy, non-technical owner:
- summary: two to four plain sentences on how the MCP server is doing and the one thing that matters most.
- actions: at most 6, most important first. Each has a priority, a short title, why (cite the numbers from the facts), and how (the concrete step, naming the console screen: AI Agents MCP, AI Models, Usage).
- risks: at most 4 short sentences on security or reliability risks you see. An empty list when there are none.
Rules: use only the facts given; never invent tools, agents or numbers. Prefer fixing a tool's description or input rules over telling people to change their agents. Do not repeat information-only findings as actions.`;

export function advisorPrompt(facts: AdvisorFacts): string {
  const compact = {
    period_days: facts.periodDays,
    totals: facts.totals,
    findings: facts.findings.map((finding) => ({ severity: finding.severity, area: finding.area, finding: finding.finding, fix: finding.fix })),
    busiest_tools: facts.tools.slice(0, 25),
    busiest_agents: facts.agents.slice(0, 25).map(({ agentId: _id, ...agent }) => agent),
    connections: facts.connections,
    api_keys: facts.apiKeys,
    unused_tools: facts.unusedTools.length,
    pending_level_requests: facts.pendingLevelRequests,
    refused_while_off: facts.refusedWhileOff,
  };
  return `Facts (JSON):\n${JSON.stringify(compact)}`;
}

/** Cleans the AI's answer: trimmed strings, at most 6 actions and 4 risks. */
export function normalizeAdvice(raw: AdvisorAdvice): AdvisorAdvice {
  const text = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");
  return {
    summary: text(raw.summary, 1200),
    actions: (Array.isArray(raw.actions) ? raw.actions : [])
      .map((action) => ({ priority: (["high", "medium", "low"] as const).includes(action.priority) ? action.priority : "medium", title: text(action.title, 160), why: text(action.why, 600), how: text(action.how, 600) }))
      .filter((action) => action.title)
      .slice(0, 6),
    risks: (Array.isArray(raw.risks) ? raw.risks : []).map((risk) => text(risk, 400)).filter(Boolean).slice(0, 4),
  };
}

/** Advice made from the findings alone, when the AI is not available. */
export function fallbackAdvice(facts: AdvisorFacts, reason: string): AdvisorAdvice {
  const urgent = facts.findings.filter((finding) => finding.severity !== "info" && finding.fix);
  return {
    summary: `The AI write-up is not available (${reason}). These are the findings that need attention, most important first.`,
    actions: urgent.slice(0, 6).map((finding) => ({ priority: finding.severity === "high" ? "high" : finding.severity === "medium" ? "medium" : "low", title: finding.finding.slice(0, 160), why: finding.finding, how: finding.fix ?? "" })),
    risks: facts.findings.filter((finding) => finding.severity === "high").map((finding) => finding.finding.slice(0, 400)).slice(0, 4),
    fallback: true,
  };
}

export const ADVISOR_STALE_MS = 10 * 60 * 1000;

/** A queued or running report older than 10 minutes was interrupted (a restart): it no longer blocks a new one. */
export function advisorReportStale(status: string, updatedAt: Date, now = Date.now()): boolean {
  return (status === "queued" || status === "running") && now - updatedAt.getTime() > ADVISOR_STALE_MS;
}

/** A report that is queued or running and fresh, or null. */
export async function runningAdvisorReport() {
  return platformTx((tx) => tx.mcpAdvisorReport.findFirst({ where: { status: { in: ["queued", "running"] }, updatedAt: { gt: new Date(Date.now() - ADVISOR_STALE_MS) } }, select: { id: true } }));
}

/** Facts first (saved, so the page shows them even if the AI fails), then the AI's advice. Never throws. */
export async function runMcpAdvisor(reportId: string): Promise<void> {
  const save = (data: Prisma.McpAdvisorReportUpdateManyMutationInput) => platformTx((tx) => tx.mcpAdvisorReport.updateMany({ where: { id: reportId }, data }));
  try {
    const report = await platformTx((tx) => tx.mcpAdvisorReport.findUnique({ where: { id: reportId }, select: { periodDays: true } }));
    if (!report) return;
    await save({ status: "running", error: null });
    const facts = await advisorFacts({ days: pickAdvisorDays(report.periodDays) });
    await save({ facts: facts as unknown as Prisma.InputJsonValue });
    const answer = await runStructured<AdvisorAdvice>({
      feature: "agents.mcp-advisor",
      system: ADVISOR_SYSTEM,
      input: [{ type: "text", text: advisorPrompt(facts) }],
      schema: ADVISOR_SCHEMA as unknown as Record<string, unknown>,
      effort: "medium",
      maxTokens: 6000,
    });
    if (answer.status !== "ok") {
      await save({ status: "done", error: answer.reason.slice(0, 500), advice: fallbackAdvice(facts, answer.status === "unavailable" ? "no AI key is set" : "the AI request failed") as unknown as Prisma.InputJsonValue });
      return;
    }
    await save({ status: "done", error: null, model: answer.usage.model, advice: normalizeAdvice(answer.data) as unknown as Prisma.InputJsonValue });
  } catch (error) {
    await save({ status: "failed", error: (error instanceof Error ? error.message : "The advisor failed.").slice(0, 500) }).catch(() => undefined);
  }
}
