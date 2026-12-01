-- Console → AI Models: group test-bench runs into comparisons (one "Run comparison" click).
ALTER TABLE "ai_calls" ADD COLUMN "bench_id" UUID;
CREATE INDEX "ai_calls_feature_bench_id_idx" ON "ai_calls"("feature", "bench_id");
