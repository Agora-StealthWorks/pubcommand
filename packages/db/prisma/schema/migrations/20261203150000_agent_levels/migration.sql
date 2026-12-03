-- AI Agents MCP: agent levels (packages/core/src/agent-levels.ts), level requests, and an index
-- on ai_agent_calls(created_at) (the MCP Advisor, the audit tools and the retention job read by date).

ALTER TABLE "ai_agents" ADD COLUMN "level" TEXT NOT NULL DEFAULT 'custom';
ALTER TABLE "ai_agents" ADD COLUMN "custom_access" JSONB;
ALTER TABLE "ai_agents" ADD COLUMN "access_from_role" BOOLEAN NOT NULL DEFAULT true;
-- Default true: an agent written by the old code during the deploy keeps its role access (the new code always sets it).

-- Existing agents keep their exact access:
--   organization agents keep their membership role (Custom, kept from their role);
--   platform agents become Platform Admin with "Can make admin changes", else Platform Viewer.
UPDATE "ai_agents" SET "level" = 'custom', "access_from_role" = true WHERE "scope" <> 'platform';
UPDATE "ai_agents" SET "level" = CASE WHEN "allow_admin_actions" THEN 'platform_admin' ELSE 'platform_viewer' END, "access_from_role" = false WHERE "scope" = 'platform';

CREATE TABLE "ai_agent_level_requests" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "agent_id" UUID NOT NULL,
    "requested_level" TEXT NOT NULL,
    "note" TEXT,
    "requested_by_id" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "decided_by_id" UUID,
    "decided_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_agent_level_requests_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ai_agent_level_requests_organization_id_status_idx" ON "ai_agent_level_requests"("organization_id", "status");
CREATE INDEX "ai_agent_level_requests_agent_id_idx" ON "ai_agent_level_requests"("agent_id");
CREATE INDEX "ai_agent_calls_created_at_idx" ON "ai_agent_calls"("created_at");

ALTER TABLE "ai_agent_level_requests" ADD CONSTRAINT "ai_agent_level_requests_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "ai_agents"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- Hand-written foreign keys (Prisma relations to core tables are not declared in the schema).
ALTER TABLE "ai_agent_level_requests" ADD CONSTRAINT "ai_agent_level_requests_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ai_agent_level_requests" ADD CONSTRAINT "ai_agent_level_requests_requested_by_id_fkey" FOREIGN KEY ("requested_by_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ai_agent_level_requests" ADD CONSTRAINT "ai_agent_level_requests_decided_by_id_fkey" FOREIGN KEY ("decided_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Row-level security, like the other agent tables.
DO $$ DECLARE table_name text; BEGIN
  FOREACH table_name IN ARRAY ARRAY['ai_agent_level_requests'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', table_name);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (public.bypass_rls() OR organization_id = public.current_org_id()) WITH CHECK (public.bypass_rls() OR organization_id = public.current_org_id())', table_name);
  END LOOP;
END $$;
