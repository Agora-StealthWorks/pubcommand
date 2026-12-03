-- Console → AI Models → MCP Advisor: saved reports (facts from the agent call log, then the AI's advice).
-- Platform table: row-level security allows access only inside platformTx (app.bypass_rls).

CREATE TABLE "mcp_advisor_reports" (
    "id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" UUID,
    "period_days" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "facts" JSONB NOT NULL DEFAULT '{}',
    "advice" JSONB,
    "model" TEXT,
    "error" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mcp_advisor_reports_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "mcp_advisor_reports_created_at_idx" ON "mcp_advisor_reports"("created_at");

ALTER TABLE "mcp_advisor_reports" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "mcp_advisor_reports" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_only ON "mcp_advisor_reports";
CREATE POLICY platform_only ON "mcp_advisor_reports" USING (public.bypass_rls()) WITH CHECK (public.bypass_rls());
