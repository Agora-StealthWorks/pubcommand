-- Console → AI Models: every AI request (speed, cost, outcome, a replayable copy) and per-feature model choices.
-- Platform tables: row-level security allows access only inside platformTx (app.bypass_rls).

CREATE TABLE "ai_calls" (
    "id" UUID NOT NULL,
    "feature" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "lane" TEXT NOT NULL,
    "requested_model" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "overridden" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL,
    "error" TEXT,
    "latency_ms" INTEGER NOT NULL,
    "input_tokens" INTEGER NOT NULL DEFAULT 0,
    "output_tokens" INTEGER NOT NULL DEFAULT 0,
    "cache_read_tokens" INTEGER NOT NULL DEFAULT 0,
    "cost_usd" DECIMAL(12,6),
    "request" JSONB,
    "output" TEXT,
    "preview" TEXT,
    "replayable" BOOLEAN NOT NULL DEFAULT false,
    "test_run" BOOLEAN NOT NULL DEFAULT false,
    "replay_of_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_calls_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ai_calls_created_at_idx" ON "ai_calls"("created_at");
CREATE INDEX "ai_calls_feature_created_at_idx" ON "ai_calls"("feature", "created_at");
CREATE INDEX "ai_calls_replay_of_id_idx" ON "ai_calls"("replay_of_id");

CREATE TABLE "ai_model_settings" (
    "feature" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "updated_by_id" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_model_settings_pkey" PRIMARY KEY ("feature")
);

DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['ai_calls', 'ai_model_settings']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format('DROP POLICY IF EXISTS platform_only ON %I', table_name);
    EXECUTE format('CREATE POLICY platform_only ON %I USING (public.bypass_rls()) WITH CHECK (public.bypass_rls())', table_name);
  END LOOP;
END $$;
