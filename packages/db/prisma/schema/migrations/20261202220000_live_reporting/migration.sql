-- Live Reporting: today's order flow per group (Reporting → Live), first built on Joe's Sandlot.
-- Platform tables (platform_only RLS), like the rest of Reporting.

CREATE TABLE "live_report_sources" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'none',
    "feed_label" TEXT NOT NULL DEFAULT '',
    "publisher_id" UUID,
    "linked_organization_id" UUID,
    "endpoint" TEXT NOT NULL DEFAULT '',
    "secret_enc" TEXT,
    "secret_hint" TEXT,
    "settings" JSONB,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "locked" BOOLEAN NOT NULL DEFAULT false,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'IDLE',
    "last_ok_at" TIMESTAMP(3),
    "last_error" TEXT,
    "updated_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "live_report_sources_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "live_order_snapshots" (
    "id" UUID NOT NULL,
    "source_id" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "orders" INTEGER NOT NULL DEFAULT 0,
    "revenue_cents" BIGINT NOT NULL DEFAULT 0,
    "board" JSONB NOT NULL,
    "captured_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "live_order_snapshots_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "live_report_sources_linked_organization_id_idx" ON "live_report_sources"("linked_organization_id");

CREATE INDEX "live_report_sources_publisher_id_idx" ON "live_report_sources"("publisher_id");

CREATE UNIQUE INDEX "live_order_snapshots_source_id_day_key" ON "live_order_snapshots"("source_id", "day");

ALTER TABLE "live_report_sources" ADD CONSTRAINT "live_report_sources_linked_organization_id_fkey" FOREIGN KEY ("linked_organization_id") REFERENCES "organizations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "live_report_sources" ADD CONSTRAINT "live_report_sources_publisher_id_fkey" FOREIGN KEY ("publisher_id") REFERENCES "ispy_publishers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "live_order_snapshots" ADD CONSTRAINT "live_order_snapshots_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "live_report_sources"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The six groups of the Agora dashboard, none connected yet: super admins add each feed on Reporting → Sources →
-- Joe's Live Boards (keys and tokens are not kept in the repository). `name` is only a fallback label: each group is
-- linked to its Publications registry publisher there, and the registry name is shown.
INSERT INTO "live_report_sources" ("id", "name", "feed_label", "sort_order", "updated_at") VALUES
  ('maha', 'MAHA', 'Real-time orders', 10, CURRENT_TIMESTAMP),
  ('banyan', 'Banyan Hill', 'Trackasaurus batch', 20, CURRENT_TIMESTAMP),
  ('paradigm', 'Paradigm Press', 'Trackasaurus batch', 30, CURRENT_TIMESTAMP),
  ('oxford', 'Oxford Group', 'Order stream', 40, CURRENT_TIMESTAMP),
  ('crowdability', 'Crowdability', 'Order stream', 50, CURRENT_TIMESTAMP),
  ('validea', 'Validea', 'Portfolio holding', 60, CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;

DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['live_report_sources', 'live_order_snapshots']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format('DROP POLICY IF EXISTS platform_only ON %I', table_name);
    EXECUTE format('CREATE POLICY platform_only ON %I USING (public.bypass_rls()) WITH CHECK (public.bypass_rls())', table_name);
  END LOOP;
END $$;
