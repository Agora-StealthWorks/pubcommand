-- Reporting: Agora sales captured from Google Sheets (admin console). All additive.
-- Platform tables: no organization_id; only platform code that sets app.bypass_rls may read or write them.

-- CreateTable
CREATE TABLE "report_sources" (
    "id" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "spreadsheet_id" TEXT NOT NULL,
    "tab" TEXT NOT NULL DEFAULT '',
    "headers" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "mapping" JSONB,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "status" TEXT NOT NULL DEFAULT 'IDLE',
    "last_error" TEXT,
    "last_sync_at" TIMESTAMP(3),
    "last_hash" TEXT,
    "cursor" INTEGER NOT NULL DEFAULT 0,
    "updated_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "report_sources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_captures" (
    "id" UUID NOT NULL,
    "source_id" TEXT NOT NULL,
    "captured_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dates" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "row_count" INTEGER NOT NULL DEFAULT 0,
    "orders" INTEGER NOT NULL DEFAULT 0,
    "revenue_cents" BIGINT NOT NULL DEFAULT 0,
    "content_hash" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'SAVED',
    "note" TEXT,
    "raw" BYTEA,
    "trigger" TEXT NOT NULL DEFAULT 'schedule',

    CONSTRAINT "sales_captures_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_records" (
    "id" UUID NOT NULL,
    "sale_date" DATE NOT NULL,
    "affiliate" TEXT NOT NULL DEFAULT '',
    "item_code" TEXT NOT NULL DEFAULT '',
    "item_name" TEXT NOT NULL DEFAULT '',
    "creative_code" TEXT NOT NULL DEFAULT '',
    "channel_type" TEXT NOT NULL DEFAULT '',
    "channel" TEXT NOT NULL DEFAULT '',
    "vendor" TEXT NOT NULL DEFAULT '',
    "channel_category" TEXT NOT NULL DEFAULT '',
    "iris_page_1" TEXT NOT NULL DEFAULT '',
    "iris_link" TEXT NOT NULL DEFAULT '',
    "orders" INTEGER NOT NULL DEFAULT 0,
    "revenue_cents" BIGINT NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "extra" JSONB,
    "capture_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sales_records_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "sales_captures_source_id_captured_at_idx" ON "sales_captures"("source_id", "captured_at");

-- CreateIndex
CREATE INDEX "sales_records_sale_date_idx" ON "sales_records"("sale_date");

-- CreateIndex
CREATE INDEX "sales_records_creative_code_sale_date_idx" ON "sales_records"("creative_code", "sale_date");

-- CreateIndex
CREATE INDEX "sales_records_item_code_sale_date_idx" ON "sales_records"("item_code", "sale_date");

-- CreateIndex
CREATE INDEX "sales_records_capture_id_idx" ON "sales_records"("capture_id");

-- AddForeignKey
ALTER TABLE "sales_captures" ADD CONSTRAINT "sales_captures_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "report_sources"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_records" ADD CONSTRAINT "sales_records_capture_id_fkey" FOREIGN KEY ("capture_id") REFERENCES "sales_captures"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- The two sources, with no sheet yet: staff paste the Google Sheet links on Reporting → Sources
-- (sheet ids are not kept in the repository).
INSERT INTO "report_sources" ("id", "label", "spreadsheet_id", "updated_at") VALUES
  ('sales_daily', 'Daily sales sheet', '', CURRENT_TIMESTAMP),
  ('sales_history', 'Sales history sheet (Jan 2022 – Nov 27 2026)', '', CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;

-- Platform tables: only platform code that sets app.bypass_rls may read or write them.
DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['report_sources', 'sales_captures', 'sales_records']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format('DROP POLICY IF EXISTS platform_only ON %I', table_name);
    EXECUTE format('CREATE POLICY platform_only ON %I USING (public.bypass_rls()) WITH CHECK (public.bypass_rls())', table_name);
  END LOOP;
END $$;
