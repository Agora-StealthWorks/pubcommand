-- Promo Model v1: the prediction model's tables and the same-list pull (docs/REPORTING.md). Additive only.
-- Platform tables (promo_model_versions, promo_pulls, promo_readings, promo_predictions, promo_model_experiments):
-- platform_only RLS like sales_records. Organization tables (promo_codes, promo_versions, copy_lab_comparisons):
-- tenant_isolation RLS like the Promo Analyzer tables.

-- AlterTable
ALTER TABLE "promos" ADD COLUMN     "breakdown" JSONB,
ADD COLUMN     "bucket" TEXT,
ADD COLUMN     "current_prediction_id" UUID,
ADD COLUMN     "current_version_id" UUID,
ADD COLUMN     "mail_month" DATE;

-- AlterTable
ALTER TABLE "promo_files" ADD COLUMN     "page_number" INTEGER,
ADD COLUMN     "storage_key" TEXT;

-- CreateTable
CREATE TABLE "promo_model_versions" (
    "id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'candidate',
    "config" JSONB NOT NULL,
    "metrics" JSONB NOT NULL DEFAULT '{}',
    "artifact_hash" TEXT,
    "trained_through" DATE,
    "promoted_at" TIMESTAMP(3),
    "promoted_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "promo_model_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "promo_pulls" (
    "id" UUID NOT NULL,
    "code_key" TEXT NOT NULL,
    "creative_code" TEXT NOT NULL,
    "bucket" TEXT NOT NULL,
    "pull" DOUBLE PRECISION NOT NULL,
    "pull_rank" DOUBLE PRECISION NOT NULL,
    "lists" INTEGER NOT NULL,
    "first_sale" DATE NOT NULL,
    "mail_month" DATE,
    "is_rerun" BOOLEAN NOT NULL DEFAULT false,
    "window_end" DATE NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'current',
    "source" TEXT NOT NULL DEFAULT 'reporting',
    "computed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "promo_pulls_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "promo_readings" (
    "id" UUID NOT NULL,
    "organization_id" UUID,
    "promo_id" UUID,
    "version_id" UUID,
    "code_key" TEXT,
    "copy_hash" TEXT NOT NULL,
    "part" TEXT NOT NULL,
    "rubric_version" TEXT NOT NULL,
    "reader_model" TEXT NOT NULL,
    "run" INTEGER NOT NULL DEFAULT 1,
    "answers" JSONB NOT NULL,
    "input_tokens" INTEGER NOT NULL DEFAULT 0,
    "output_tokens" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "promo_readings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "promo_predictions" (
    "id" UUID NOT NULL,
    "organization_id" UUID,
    "promo_id" UUID,
    "version_id" UUID,
    "creative_code" TEXT,
    "code_key" TEXT,
    "product" TEXT NOT NULL,
    "bucket" TEXT NOT NULL,
    "scored_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "mail_month" DATE,
    "copy_hash" TEXT NOT NULL,
    "model_version" TEXT NOT NULL,
    "rubric_versions" JSONB NOT NULL,
    "reader_models" JSONB NOT NULL,
    "score_final" DOUBLE PRECISION NOT NULL,
    "score_copy" DOUBLE PRECISION NOT NULL,
    "score_product_avg" DOUBLE PRECISION NOT NULL,
    "score_h2h" DOUBLE PRECISION NOT NULL,
    "percentile" DOUBLE PRECISION NOT NULL,
    "band" TEXT NOT NULL,
    "parts" JSONB NOT NULL,
    "late" BOOLEAN NOT NULL DEFAULT false,
    "reading_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "pull_rank" DOUBLE PRECISION,
    "pull_measured_at" TIMESTAMP(3),

    CONSTRAINT "promo_predictions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "promo_model_experiments" (
    "id" UUID NOT NULL,
    "config" JSONB NOT NULL,
    "hypothesis" TEXT NOT NULL,
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "metrics" JSONB NOT NULL DEFAULT '{}',
    "n" INTEGER NOT NULL DEFAULT 0,
    "tried_count" INTEGER NOT NULL DEFAULT 0,
    "holdout_checked" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "promo_model_experiments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "promo_codes" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "promo_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "code_key" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'manual',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "promo_codes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "promo_versions" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "promo_id" UUID NOT NULL,
    "label" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "source" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "copy_hash" TEXT NOT NULL,
    "word_count" INTEGER NOT NULL DEFAULT 0,
    "page_count" INTEGER,
    "iris_page" TEXT,
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "mail_month" DATE,
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "promo_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "copy_lab_comparisons" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "product" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "variants" JSONB NOT NULL,
    "ranking_run1" JSONB NOT NULL,
    "ranking_run2" JSONB NOT NULL,
    "too_close" BOOLEAN NOT NULL DEFAULT false,
    "split_test_winner" TEXT,
    "recorded_at" TIMESTAMP(3),
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "copy_lab_comparisons_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "promo_pulls_kind_bucket_idx" ON "promo_pulls"("kind", "bucket");

-- CreateIndex
CREATE UNIQUE INDEX "promo_pulls_code_key_bucket_kind_source_key" ON "promo_pulls"("code_key", "bucket", "kind", "source");

-- CreateIndex
CREATE INDEX "promo_readings_copy_hash_part_rubric_version_reader_model_idx" ON "promo_readings"("copy_hash", "part", "rubric_version", "reader_model");

-- CreateIndex
CREATE INDEX "promo_readings_promo_id_idx" ON "promo_readings"("promo_id");

-- CreateIndex
CREATE INDEX "promo_predictions_code_key_bucket_idx" ON "promo_predictions"("code_key", "bucket");

-- CreateIndex
CREATE INDEX "promo_predictions_promo_id_scored_at_idx" ON "promo_predictions"("promo_id", "scored_at");

-- CreateIndex
CREATE INDEX "promo_predictions_organization_id_scored_at_idx" ON "promo_predictions"("organization_id", "scored_at");

-- CreateIndex
CREATE INDEX "promo_model_experiments_created_at_idx" ON "promo_model_experiments"("created_at");

-- CreateIndex
CREATE INDEX "promo_codes_code_key_idx" ON "promo_codes"("code_key");

-- CreateIndex
CREATE INDEX "promo_codes_organization_id_idx" ON "promo_codes"("organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "promo_codes_promo_id_kind_code_key_key" ON "promo_codes"("promo_id", "kind", "code_key");

-- CreateIndex
CREATE INDEX "promo_versions_organization_id_promo_id_idx" ON "promo_versions"("organization_id", "promo_id");

-- CreateIndex
CREATE INDEX "promo_versions_copy_hash_idx" ON "promo_versions"("copy_hash");

-- CreateIndex
CREATE INDEX "copy_lab_comparisons_organization_id_brand_id_created_at_idx" ON "copy_lab_comparisons"("organization_id", "brand_id", "created_at");

-- AddForeignKey
ALTER TABLE "promos" ADD CONSTRAINT "promos_current_version_id_fkey" FOREIGN KEY ("current_version_id") REFERENCES "promo_versions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promo_codes" ADD CONSTRAINT "promo_codes_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promo_codes" ADD CONSTRAINT "promo_codes_promo_id_fkey" FOREIGN KEY ("promo_id") REFERENCES "promos"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promo_versions" ADD CONSTRAINT "promo_versions_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promo_versions" ADD CONSTRAINT "promo_versions_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "promo_versions" ADD CONSTRAINT "promo_versions_promo_id_fkey" FOREIGN KEY ("promo_id") REFERENCES "promos"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "copy_lab_comparisons" ADD CONSTRAINT "copy_lab_comparisons_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "copy_lab_comparisons" ADD CONSTRAINT "copy_lab_comparisons_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Allowed values.
ALTER TABLE "promo_model_versions" ADD CONSTRAINT "promo_model_versions_status_check" CHECK ("status" IN ('production', 'candidate', 'retired'));
ALTER TABLE "promo_pulls" ADD CONSTRAINT "promo_pulls_bucket_check" CHECK ("bucket" IN ('front_end', 'back_end'));
ALTER TABLE "promo_pulls" ADD CONSTRAINT "promo_pulls_kind_check" CHECK ("kind" IN ('current', 'frozen30'));
ALTER TABLE "promo_pulls" ADD CONSTRAINT "promo_pulls_source_check" CHECK ("source" IN ('reporting', 'testbed'));
ALTER TABLE "promo_readings" ADD CONSTRAINT "promo_readings_part_check" CHECK ("part" IN ('r1', 'r2', 'opening', 'lead', 'h2h', 'transcript'));
ALTER TABLE "promo_predictions" ADD CONSTRAINT "promo_predictions_bucket_check" CHECK ("bucket" IN ('front_end', 'back_end'));
ALTER TABLE "promo_predictions" ADD CONSTRAINT "promo_predictions_band_check" CHECK ("band" IN ('low', 'middle', 'high'));
ALTER TABLE "promo_model_experiments" ADD CONSTRAINT "promo_model_experiments_hypothesis_check" CHECK (btrim("hypothesis") <> '');
ALTER TABLE "promo_codes" ADD CONSTRAINT "promo_codes_kind_check" CHECK ("kind" IN ('creative', 'campaign', 'list', 'order_form', 'alias'));
ALTER TABLE "promo_versions" ADD CONSTRAINT "promo_versions_status_check" CHECK ("status" IN ('draft', 'live', 'retired'));
ALTER TABLE "promo_versions" ADD CONSTRAINT "promo_versions_source_check" CHECK ("source" IN ('docx', 'pdf_text', 'vision_transcript', 'video_transcript', 'pasted', 'page_capture'));
ALTER TABLE "promos" ADD CONSTRAINT "promos_bucket_check" CHECK ("bucket" IS NULL OR "bucket" IN ('front_end', 'back_end'));

-- At most one production model version.
CREATE UNIQUE INDEX "promo_model_versions_one_production" ON "promo_model_versions" ((true)) WHERE "status" = 'production';

-- Readings are immutable (deleting is allowed, e.g. when an organization is purged).
CREATE OR REPLACE FUNCTION public.reject_promo_reading_update()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'promo_readings is immutable';
END;
$$;

DROP TRIGGER IF EXISTS promo_readings_no_update ON promo_readings;
CREATE TRIGGER promo_readings_no_update
  BEFORE UPDATE ON promo_readings
  FOR EACH ROW
  EXECUTE FUNCTION public.reject_promo_reading_update();

-- Predictions are frozen: only pull_rank and pull_measured_at may be filled in later, once.
CREATE OR REPLACE FUNCTION public.guard_promo_prediction_update()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF (to_jsonb(NEW) - 'pull_rank' - 'pull_measured_at') IS DISTINCT FROM (to_jsonb(OLD) - 'pull_rank' - 'pull_measured_at') THEN
    RAISE EXCEPTION 'promo_predictions is frozen: only pull_rank and pull_measured_at can be filled in';
  END IF;
  IF (OLD.pull_rank IS NOT NULL AND NEW.pull_rank IS DISTINCT FROM OLD.pull_rank)
     OR (OLD.pull_measured_at IS NOT NULL AND NEW.pull_measured_at IS DISTINCT FROM OLD.pull_measured_at) THEN
    RAISE EXCEPTION 'promo_predictions is frozen: pull_rank and pull_measured_at are filled in once';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS promo_predictions_frozen ON promo_predictions;
CREATE TRIGGER promo_predictions_frozen
  BEFORE UPDATE ON promo_predictions
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_promo_prediction_update();

-- A frozen 30-day pull is a snapshot: never updated.
CREATE OR REPLACE FUNCTION public.guard_promo_pull_update()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.kind = 'frozen30' THEN
    RAISE EXCEPTION 'promo_pulls frozen30 rows are never updated';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS promo_pulls_frozen ON promo_pulls;
CREATE TRIGGER promo_pulls_frozen
  BEFORE UPDATE ON promo_pulls
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_promo_pull_update();

-- Platform tables: only platform code that sets app.bypass_rls may read or write them.
DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['promo_model_versions', 'promo_pulls', 'promo_readings', 'promo_predictions', 'promo_model_experiments']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format('DROP POLICY IF EXISTS platform_only ON %I', table_name);
    EXECUTE format('CREATE POLICY platform_only ON %I USING (public.bypass_rls()) WITH CHECK (public.bypass_rls())', table_name);
  END LOOP;
END $$;

-- Tenant isolation for the organization tables (same policy as the Promo Analyzer tables).
DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['promo_codes', 'promo_versions', 'copy_lab_comparisons']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', table_name);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (public.bypass_rls() OR organization_id = public.current_org_id()) WITH CHECK (public.bypass_rls() OR organization_id = public.current_org_id())',
      table_name
    );
  END LOOP;
END $$;
