import { platformTx } from "@pubcommand/db";
import { runMcpAdvisor, runningAdvisorReport } from "@/features/agents/advisor";
import { defineJob } from "@/lib/jobs/types";

/** The MCP Advisor's nightly report (last 7 days), so Console → AI Models → MCP Advisor opens on a fresh one. */
export const agentsMcpAdvisor = defineJob({
  name: "agents.mcp-advisor",
  description: "Write the MCP Advisor's nightly report on the AI Agents MCP server (last 7 days): findings from the agent call log, then the AI's advice.",
  schedule: "23 5 * * *",
  timeoutMs: 10 * 60_000,
  async run(ctx) {
    // Once a day: a nightly report already made in the last 20 hours (a retry, Run now) is enough.
    const recent = await platformTx((tx) =>
      tx.mcpAdvisorReport.findFirst({ where: { createdById: null, status: "done", createdAt: { gt: new Date(ctx.scheduledFor.getTime() - 20 * 3_600_000) } }, select: { id: true } }),
    );
    if (recent) return { skipped: "already ran today", reportId: recent.id };
    if (await runningAdvisorReport()) return { skipped: "a report is being written" };
    const report = await platformTx((tx) => tx.mcpAdvisorReport.create({ data: { createdById: null, periodDays: 7 }, select: { id: true } }));
    await runMcpAdvisor(report.id);
    const done = await platformTx((tx) => tx.mcpAdvisorReport.findUnique({ where: { id: report.id }, select: { status: true, model: true } }));
    return { reportId: report.id, status: done?.status ?? "unknown", model: done?.model ?? null };
  },
});
