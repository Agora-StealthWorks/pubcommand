import { agentAllowsIn, isAgentLevel, parseCustomAccess, type ToolEffect } from "@pubcommand/core";

/**
 * The refusal behind assertAgentMay (lib/auth.ts): what an AI agent using the app through the
 * page bridge may do in a server action, and how the refusal reaches the agent as a plain message.
 */

export const AGENT_REFUSED_MESSAGE = "This AI agent's level does not allow that. An admin can change its level in AI Agents MCP.";

/** A server action refused an AI agent. Carries the message the agent sees. */
export class AgentRefusedError extends Error {
  constructor(message: string = AGENT_REFUSED_MESSAGE) {
    super(message);
    this.name = "AgentRefusedError";
  }
}

export type GuardAgent = { scope: "organization" | "platform"; level: string; customAccess: unknown; accessFromRole: boolean };

/**
 * The refusal message for an agent doing `effect` in app `moduleId`, or null when allowed (and
 * always null for people: agent is null). A Custom organization agent's delete and admin need
 * MANAGE on that app (agentAllowsIn).
 */
export function agentRefusal(agent: GuardAgent | null, effect: ToolEffect, moduleId: string | null): string | null {
  if (!agent) return null;
  const level = isAgentLevel(agent.level) ? agent.level : "custom";
  const allowed = agentAllowsIn({ level, scope: agent.scope, customAccess: parseCustomAccess(agent.customAccess), accessFromRole: agent.scope === "organization" && agent.accessFromRole }, effect, moduleId);
  return allowed ? null : AGENT_REFUSED_MESSAGE;
}

/**
 * Where to send a refused request so the page bridge reads the refusal like any form error: the
 * page it came from (middleware's x-pc-pathname / x-pc-search) with ?error=. Null without a path.
 */
export function refusalLocation(pathname: string | null, search: string | null, message: string): string | null {
  if (!pathname || !pathname.startsWith("/") || pathname.startsWith("//")) return null;
  const params = new URLSearchParams(search ?? "");
  params.delete("notice");
  params.set("error", message);
  return `${pathname}?${params.toString()}`;
}
