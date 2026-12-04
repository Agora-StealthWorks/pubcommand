import { logAgentCall, type AgentContext } from "./context";
import { SWITCHED_OFF_STATUS, SWITCHED_OFF_TOOL, mcpSwitchedOff, switchedOffLogAllowed } from "./kill-switch";
import { toolContent } from "./mcp";
import { ToolError, findTool } from "./tools";

/**
 * One MCP tools/call (app/api/mcp/route.ts), logged to ai_agent_calls. The emergency off switch is read again
 * before every call, so a batch of up to 20 calls stops at the next call once someone switches the MCP off
 * (the request itself was let in by authenticateAgent before the flip). The refused call is a tool error,
 * logged like a refused request (SWITCHED_OFF_TOOL, at most 30 a minute per agent) and never run.
 */
export async function runAgentTool(ctx: AgentContext, name: string, args: Record<string, unknown>) {
  const switched = await mcpSwitchedOff(ctx.organization.id);
  if (switched.off) {
    if (await switchedOffLogAllowed(ctx.organization.id, ctx.agent.id)) {
      await logAgentCall({ organizationId: ctx.organization.id, agentId: ctx.agent.id, tool: SWITCHED_OFF_TOOL, status: SWITCHED_OFF_STATUS, message: switched.message, durationMs: 0 });
    }
    return toolContent(switched.message, true);
  }
  const tool = findTool(ctx, name);
  if (!tool) return null;
  const started = performance.now();
  try {
    const result = await tool.run(ctx, args);
    await logAgentCall({ organizationId: ctx.organization.id, agentId: ctx.agent.id, tool: name, status: "ok", targetType: result.targetType, targetId: result.targetId, durationMs: performance.now() - started });
    return toolContent(result.data, false, result.images);
  } catch (error) {
    const known = error instanceof ToolError;
    if (!known) console.error("[agents] tool failed", name, error);
    const message = known ? error.message : "Something went wrong on PubCommand's side. Try again.";
    await logAgentCall({ organizationId: ctx.organization.id, agentId: ctx.agent.id, tool: name, status: known && /permission/i.test(message) ? "denied" : "error", message, durationMs: performance.now() - started });
    return toolContent(message, true);
  }
}
