-- Reporting → Publication size: daily list sizes by pub code (platform table). All additive.

CREATE TABLE "pub_size_snapshots" (
    "id" UUID NOT NULL,
    "snap_date" DATE NOT NULL,
    "item_code" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "sheet_row" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "pub_size_snapshots_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "pub_size_snapshots_snap_date_item_code_key" ON "pub_size_snapshots"("snap_date", "item_code");
CREATE INDEX "pub_size_snapshots_item_code_snap_date_idx" ON "pub_size_snapshots"("item_code", "snap_date");

-- Its source: the daily list size sheet (link pasted on Reporting → Sources; ids are not kept in the repository).
INSERT INTO "report_sources" ("id", "label", "spreadsheet_id", "updated_at") VALUES
  ('pub_sizes', 'Publication size sheet (daily)', '', CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;

ALTER TABLE "pub_size_snapshots" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pub_size_snapshots" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_only ON "pub_size_snapshots";
CREATE POLICY platform_only ON "pub_size_snapshots" USING (public.bypass_rls()) WITH CHECK (public.bypass_rls());
