-- AI Agents MCP emergency off switch, per organization. While agents_off_at is set every agent call of the
-- organization is refused (MCP, page bridge, OAuth); nothing is deleted, so clearing it restores everything.
ALTER TABLE "ai_agent_settings" ADD COLUMN "agents_off_at" TIMESTAMP(3);
ALTER TABLE "ai_agent_settings" ADD COLUMN "agents_off_by_id" UUID;
ALTER TABLE "ai_agent_settings" ADD COLUMN "agents_off_reason" TEXT;
-- Hand-written foreign key (Prisma relations to core tables are not declared in the schema): the person who
-- switched it off; removing that user keeps the switch off and only forgets who did it.
ALTER TABLE "ai_agent_settings" ADD CONSTRAINT "ai_agent_settings_agents_off_by_id_fkey" FOREIGN KEY ("agents_off_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
