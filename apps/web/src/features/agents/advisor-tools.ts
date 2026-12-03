import { platformTx } from "@pubcommand/db";
import type { AgentContext } from "./context";
import { advisorFacts, pickAdvisorDays } from "./advisor";
import type { Tool } from "./tool-kit";

/** The MCP Advisor for platform agents: the same facts as Console → AI Models → MCP Advisor, plus the latest report. Read-only. */

const platform = (ctx: AgentContext) => ctx.scope === "platform";

export const ADVISOR_TOOLS: Tool[] = [
  {
    name: "mcp_advisor",
    title: "MCP Advisor",
    description:
      "How the AI Agents MCP server is doing over the last 7 or 30 days: calls, error, refusal and rate-limit rates by tool and by agent, slow tools, idle agents, unused keys and connectors, connections by client, tools never used, with findings by severity and a suggested fix each. Also returns the latest saved advisor report (the AI's prioritized actions and risks).",
    inputSchema: { type: "object", properties: { days: { type: "integer", enum: [7, 30], description: "The period: 7 (default) or 30 days." } }, additionalProperties: false },
    readOnly: true,
    // TODO(merge, Builder A): Tool gets `effect`; then drop the `as Tool` cast below.
    effect: "read",
    available: platform,
    run: async (_ctx, args) => {
      const days = pickAdvisorDays(args.days);
      const [facts, report] = await Promise.all([
        advisorFacts({ days }),
        platformTx((tx) => tx.mcpAdvisorReport.findFirst({ where: { status: "done" }, orderBy: { createdAt: "desc" }, select: { id: true, createdAt: true, periodDays: true, advice: true, model: true } })),
      ]);
      return {
        data: {
          facts,
          latest_report: report ? { id: report.id, created_at: report.createdAt.toISOString(), period_days: report.periodDays, model: report.model, advice: report.advice } : null,
        },
      };
    },
  } as Tool,
];
