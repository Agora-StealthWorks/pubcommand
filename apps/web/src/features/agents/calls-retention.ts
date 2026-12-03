import { platformTx } from "@pubcommand/db";

const DAY = 86_400_000;
const BATCH = 5_000;
const MAX_BATCHES = 200;

/** Removes AI agent call records (ai_agent_calls) older than 180 days, in batches; MCP Advisor reports after 365 days. */
export async function trimAgentCalls(now = new Date()): Promise<{ removed: number; batches: number; reportsRemoved: number }> {
  const cutoff = new Date(now.getTime() - 180 * DAY);
  let removed = 0;
  let batches = 0;
  while (batches < MAX_BATCHES) {
    const count = await platformTx(
      (tx) => tx.$executeRaw`DELETE FROM ai_agent_calls WHERE id IN (SELECT id FROM ai_agent_calls WHERE created_at < ${cutoff} LIMIT ${BATCH})`,
    );
    batches += 1;
    removed += count;
    if (count < BATCH) break;
  }
  const reportsRemoved = (await platformTx((tx) => tx.mcpAdvisorReport.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - 365 * DAY) } } }))).count;
  return { removed, batches, reportsRemoved };
}
