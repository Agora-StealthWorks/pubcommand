import type { ToolEffect } from "@pubcommand/core";
import type { AgentContext } from "./context";
import type { ToolImage } from "./mcp";

/** Shared pieces of the MCP tools: the tool shape, its error, and argument readers. */

export class ToolError extends Error {}

/** True when the agent's level allows a tool effect. The tool gate (tools.ts) uses it; a tool's run may check again. */
export function agentAllows(ctx: Pick<AgentContext, "effects">, effect: ToolEffect): boolean {
  return ctx.effects.includes(effect);
}

const EFFECT_WORDS: Record<ToolEffect, string> = { read: "read", write: "make changes", delete: "delete or merge", admin: "make admin changes" };

/**
 * A second check inside a tool's run (the gate in tools.ts already hides tools the level does not
 * allow): refuses when the agent's level does not allow the effect.
 */
export function requireEffect(ctx: Pick<AgentContext, "effects">, effect: ToolEffect): void {
  if (!agentAllows(ctx, effect)) throw new ToolError(`This agent's level does not let it ${EFFECT_WORDS[effect]}. An admin can change its level in AI Agents MCP.`);
}

type JsonSchema = Record<string, unknown>;
export type ToolResult = { data: unknown; targetType?: string; targetId?: string; /** Images returned with the result (MCP image content), e.g. a screenshot. */ images?: ToolImage[] };
export type Tool = {
  name: string;
  title: string;
  description: string;
  inputSchema: JsonSchema;
  /**
   * What the tool does: read, write (create, edit, publish), delete (delete, retire, merge,
   * restore: always undoable, with a reason) or admin (organization or platform admin functions,
   * with a reason). The agent's level decides which effects it may use; that check is made once,
   * in tools.ts (toolsFor / findTool), so `available` and `run` never check levels themselves.
   */
  effect: ToolEffect;
  /** Group on the Permissions page when it is not the tool's app (e.g. "registry", "platform"). */
  area?: string;
  /** Delete tools: how to undo it, in a few words (e.g. "restore_notes", "Calendar → Trash"). */
  undo?: string;
  /**
   * The app permission an organization agent needs to run it, when it is more than reading the app
   * (e.g. "websites.write"). Shown on Console → AI Agents MCP → Permissions; the read permission is
   * found from `available` (features/agents/catalog.ts). The tool still checks it in `run`.
   */
  permission?: string;
  /**
   * Shown in tools/list only when this returns true (and the level allows `effect`). Check only
   * the app (entitled, readable by the agent), the permission and the scope (platform-only or
   * organization-only tools); never the level.
   */
  available: (ctx: AgentContext) => boolean;
  run: (ctx: AgentContext, args: Record<string, unknown>) => Promise<ToolResult>;
};

// ── argument readers ────────────────────────────────────────────────────────

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function str(args: Record<string, unknown>, key: string, max = 300): string | undefined {
  const value = args[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") throw new ToolError(`${key} must be a string.`);
  return value.slice(0, max);
}
export function uuid(args: Record<string, unknown>, key: string, required = true): string | undefined {
  const value = str(args, key, 40)?.trim();
  if (!value) {
    if (required) throw new ToolError(`${key} is required.`);
    return undefined;
  }
  if (!UUID.test(value)) throw new ToolError(`${key} must be an id from a list_ tool.`);
  return value.toLowerCase();
}
export function strings(args: Record<string, unknown>, key: string): string[] | undefined {
  const value = args[key];
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) throw new ToolError(`${key} must be a list of strings.`);
  return (value as string[]).slice(0, 30).map((item) => item.slice(0, 60));
}
export function date(args: Record<string, unknown>, key: string): Date | undefined {
  const value = str(args, key, 40);
  if (!value) return undefined;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) throw new ToolError(`${key} must be an ISO 8601 date-time, e.g. 2026-12-01T14:00:00Z.`);
  return parsed;
}
export function limit(args: Record<string, unknown>, fallback = 20): number {
  const value = Number(args.limit ?? fallback);
  return Number.isFinite(value) ? Math.max(1, Math.min(100, Math.round(value))) : fallback;
}
export function oneOf<T extends string>(args: Record<string, unknown>, key: string, allowed: readonly T[], fallback?: T): T | undefined {
  const value = str(args, key, 40);
  if (value === undefined || value === "") return fallback;
  if (!(allowed as readonly string[]).includes(value)) throw new ToolError(`${key} must be one of: ${allowed.join(", ")}.`);
  return value as T;
}

