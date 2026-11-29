-- Track Record publication records: each publication's source (shared Airtable or its own Google Sheet),
-- the trades read from it, and the one shared Airtable connection. All additive.

-- CreateTable
CREATE TABLE "track_record_services" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "publication_id" UUID NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'NONE',
    "airtable_pub_code" TEXT,
    "airtable_portfolios" JSONB,
    "sheet_id" TEXT,
    "sheet_tabs" JSONB,
    "column_map" JSONB,
    "editor_aliases" JSONB,
    "kind" TEXT NOT NULL DEFAULT 'TRADING',
    "weighted" BOOLEAN NOT NULL DEFAULT false,
    "by_editor" BOOLEAN NOT NULL DEFAULT false,
    "premium_capture" BOOLEAN NOT NULL DEFAULT false,
    "benchmark" TEXT NOT NULL DEFAULT 'SPY',
    "last_sync_at" TIMESTAMP(3),
    "last_sync_ok" BOOLEAN,
    "last_sync_message" TEXT,
    "last_sync_issues" JSONB,
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "track_record_services_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "track_record_trades" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "service_id" UUID NOT NULL,
    "source_key" TEXT NOT NULL,
    "tab" TEXT NOT NULL DEFAULT '',
    "row" INTEGER NOT NULL DEFAULT 0,
    "portfolio" TEXT NOT NULL DEFAULT '',
    "editor" TEXT,
    "name" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "underlying" TEXT NOT NULL,
    "asset_type" TEXT NOT NULL DEFAULT 'STOCK',
    "side" TEXT NOT NULL DEFAULT 'LONG',
    "status" TEXT NOT NULL,
    "open_date" DATE NOT NULL,
    "close_date" DATE,
    "entry_price" DOUBLE PRECISION,
    "exit_price" DOUBLE PRECISION,
    "return_pct" DOUBLE PRECISION,
    "weight" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "premium_capture" DOUBLE PRECISION,
    "hold_days" INTEGER,
    "bench_return_pct" DOUBLE PRECISION,
    "airtable_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "track_record_trades_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "track_record_connection" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "airtable_base" TEXT,
    "portfolios_table" TEXT,
    "positions_table" TEXT,
    "trades_table" TEXT,
    "airtable_token_enc" TEXT,
    "google_key_enc" TEXT,
    "google_client_email" TEXT,
    "pub_codes" JSONB,
    "checked_at" TIMESTAMP(3),
    "check_ok" BOOLEAN,
    "check_message" TEXT,
    "updated_by_id" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "track_record_connection_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "track_record_services_publication_id_key" ON "track_record_services"("publication_id");

-- CreateIndex
CREATE INDEX "track_record_services_organization_id_brand_id_idx" ON "track_record_services"("organization_id", "brand_id");

-- CreateIndex
CREATE INDEX "track_record_trades_organization_id_service_id_close_date_idx" ON "track_record_trades"("organization_id", "service_id", "close_date");

-- CreateIndex
CREATE UNIQUE INDEX "track_record_trades_service_id_source_key_key" ON "track_record_trades"("service_id", "source_key");

-- AddForeignKey
ALTER TABLE "track_record_trades" ADD CONSTRAINT "track_record_trades_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "track_record_services"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "track_record_services" ADD CONSTRAINT "track_record_services_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "track_record_services" ADD CONSTRAINT "track_record_services_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "track_record_services" ADD CONSTRAINT "track_record_services_publication_id_fkey" FOREIGN KEY ("publication_id") REFERENCES "calendar_publications"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "track_record_trades" ADD CONSTRAINT "track_record_trades_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "track_record_trades" ADD CONSTRAINT "track_record_trades_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE CASCADE ON UPDATE CASCADE;

DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['track_record_services', 'track_record_trades']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', table_name);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (public.bypass_rls() OR organization_id = public.current_org_id()) WITH CHECK (public.bypass_rls() OR organization_id = public.current_org_id())', table_name);
  END LOOP;
END $$;
