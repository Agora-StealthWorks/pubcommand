"use server";

import { appendPlatformAudit, platformTx } from "@pubcommand/db";
import { after } from "next/server";
import { redirect } from "next/navigation";
import { pickAdvisorDays, runMcpAdvisor, runningAdvisorReport } from "./advisor";
import { superAdminCtx } from "./platform-access";

const PAGE = "/ai-models/mcp-advisor";

/** "Ask the advisor" (Console → AI Models → MCP Advisor): saves a report row, then works it out in the background. Super admins only. */
export async function askMcpAdvisorAction(formData: FormData) {
  const ctx = await superAdminCtx();
  if (!ctx) redirect("/?error=Only super admins can use the MCP Advisor.");
  const days = pickAdvisorDays(formData.get("days"));
  const back = (kind: "notice" | "error", message: string) => `${PAGE}?days=${days}&${kind}=${encodeURIComponent(message)}`;
  if (await runningAdvisorReport()) redirect(back("notice", "The advisor is already working on a report."));
  const report = await platformTx((tx) => tx.mcpAdvisorReport.create({ data: { createdById: ctx.userId, periodDays: days }, select: { id: true } }));
  await appendPlatformAudit({ actorId: ctx.userId, action: "agents.mcp_advisor.asked", targetType: "mcp_advisor_report", targetId: report.id, metadata: { periodDays: days } });
  after(() => runMcpAdvisor(report.id));
  redirect(`${PAGE}?days=${days}`);
}
