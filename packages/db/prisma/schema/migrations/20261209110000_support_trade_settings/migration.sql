-- Track-record lookup settings per brand (Support Knowledge → Agents → Track record lookups).
ALTER TABLE "support_settings" ADD COLUMN "trades_recent_days" INTEGER NOT NULL DEFAULT 90;
ALTER TABLE "support_settings" ADD COLUMN "trades_max_results" INTEGER NOT NULL DEFAULT 10;
ALTER TABLE "support_settings" ADD COLUMN "trades_allow_ranking" BOOLEAN NOT NULL DEFAULT false;
