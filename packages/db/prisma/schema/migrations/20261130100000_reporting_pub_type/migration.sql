-- Reporting: Pub Type (Front-End / Back-End / Product) as its own column, for the Sales page buttons. Additive.

ALTER TABLE "sales_records" ADD COLUMN "pub_type" TEXT NOT NULL DEFAULT '';

-- Rows already saved kept the sheet's "Pub Type" column in extra (it was not mapped yet): copy it over.
-- sales_records has FORCE ROW LEVEL SECURITY, so the update runs with the platform bypass on.
SELECT set_config('app.bypass_rls', 'on', false);
UPDATE "sales_records" SET "pub_type" = left(btrim("extra"->>'Pub Type'), 500)
WHERE "extra" ? 'Pub Type' AND "pub_type" = '';
SELECT set_config('app.bypass_rls', 'off', false);
