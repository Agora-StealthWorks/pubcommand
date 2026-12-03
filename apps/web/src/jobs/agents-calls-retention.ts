import { trimAgentCalls } from "@/features/agents/calls-retention";
import { defineJob } from "@/lib/jobs/types";

/** Keeps the AI agent call log to 180 days (features/agents/calls-retention.ts). */
export const agentsCallsRetention = defineJob({
  name: "agents.calls-retention",
  description: "Remove AI agent call records older than 180 days (the AI Agents MCP activity log and the MCP Advisor read them) and MCP Advisor reports older than a year.",
  schedule: "41 4 * * *",
  run: () => trimAgentCalls(),
});
