-- AI Agents MCP: at most one pending level request per agent (its owner asks once; an org admin decides).
CREATE UNIQUE INDEX "ai_agent_level_requests_one_pending" ON "ai_agent_level_requests" ("agent_id") WHERE "status" = 'pending';
