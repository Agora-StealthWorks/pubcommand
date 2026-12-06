-- Support Knowledge upgrades: agent tone, topics to avoid and pricing script; last FAQ import status.
-- Additive columns with constant defaults only (no table rewrite, no data change).
ALTER TABLE "support_agent_profiles" ADD COLUMN "tone" TEXT NOT NULL DEFAULT 'warm';
ALTER TABLE "support_agent_profiles" ADD COLUMN "avoid_topics" TEXT NOT NULL DEFAULT '';
ALTER TABLE "support_agent_profiles" ADD COLUMN "pricing_script" TEXT NOT NULL DEFAULT '';
ALTER TABLE "support_settings" ADD COLUMN "last_faq_import" JSONB;
