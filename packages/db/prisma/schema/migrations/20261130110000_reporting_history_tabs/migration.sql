-- Reporting: the history import reads several sheets (one link per line) and every tab of each, with per-tab
-- progress. Additive.
ALTER TABLE "report_sources" ADD COLUMN "progress" JSONB;
ALTER TABLE "report_sources" ADD COLUMN "sheet_ids" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- The history sheet saved so far becomes the first of the list (report_sources has FORCE RLS).
SELECT set_config('app.bypass_rls', 'on', false);
UPDATE "report_sources" SET "sheet_ids" = ARRAY["spreadsheet_id"] WHERE "id" = 'sales_history' AND "spreadsheet_id" <> '' AND "sheet_ids" = ARRAY[]::TEXT[];
SELECT set_config('app.bypass_rls', 'off', false);
