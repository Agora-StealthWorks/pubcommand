-- Reporting: Monthly mail date (when the promo code was created) as its own column. Additive.
-- Adding a nullable column takes no table rewrite, so an import running at the same time carries on.

ALTER TABLE "sales_records" ADD COLUMN "mail_date" DATE;

-- Rows saved before this kept the sheet's "Monthly mail date" in extra (it was not mapped yet): copy it over.
-- Dates as 2026-11-28, 11/28/2026 or a Sheets serial number; anything else is left empty.
CREATE OR REPLACE FUNCTION pg_temp.reporting_mail_date(value text) RETURNS date LANGUAGE plpgsql AS $$
BEGIN
  value := btrim(value);
  IF value ~ '^\d{4}-\d{1,2}-\d{1,2}' THEN RETURN to_date(substr(value, 1, 10), 'YYYY-MM-DD'); END IF;
  IF value ~ '^\d{1,2}/\d{1,2}/\d{4}$' THEN RETURN to_date(value, 'MM/DD/YYYY'); END IF;
  IF value ~ '^\d{5}(\.\d+)?$' THEN RETURN date '1899-12-30' + floor(value::numeric)::int; END IF;
  RETURN NULL;
EXCEPTION WHEN others THEN
  RETURN NULL;
END $$;

-- sales_records has FORCE ROW LEVEL SECURITY, so the update runs with the platform bypass on.
SELECT set_config('app.bypass_rls', 'on', false);
UPDATE "sales_records" AS r
SET "mail_date" = pg_temp.reporting_mail_date(x.value)
FROM (
  SELECT s."id", e.value
  FROM "sales_records" s, jsonb_each_text(s."extra") e
  WHERE s."extra" IS NOT NULL AND regexp_replace(lower(e.key), '[^a-z0-9]', '', 'g') IN ('monthlymaildate', 'maildate', 'mailingdate')
) AS x
WHERE r."id" = x."id" AND r."mail_date" IS NULL;
SELECT set_config('app.bypass_rls', 'off', false);
