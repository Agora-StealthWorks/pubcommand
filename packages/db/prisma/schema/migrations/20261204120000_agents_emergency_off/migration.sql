-- AI Agents MCP emergency off switch, per organization. While agents_off_at is set every agent call of the
-- organization is refused (MCP, page bridge, OAuth); nothing is deleted, so clearing it restores everything.
ALTER TABLE "ai_agent_settings" ADD COLUMN "agents_off_at" TIMESTAMP(3);
ALTER TABLE "ai_agent_settings" ADD COLUMN "agents_off_by_id" UUID;
ALTER TABLE "ai_agent_settings" ADD COLUMN "agents_off_reason" TEXT;
