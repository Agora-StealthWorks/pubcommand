-- Editorial planner (Calendar → Planner): publishing schedules on Publication Setup records, and skipped dates.
-- Planner slots are computed from the schedule (modules/editorial/schedule.ts), never stored.

-- The publishing schedule replaces the free-text frequency as the thing people edit. `frequency` stays as the
-- schedule's plain word (recomputed on every schedule save); until a schedule is saved it keeps the old text.
ALTER TABLE "calendar_publications" ADD COLUMN "publishing_schedule" JSONB,
ADD COLUMN "schedule_writer_id" UUID;

ALTER TABLE "calendar_publications" ADD CONSTRAINT "calendar_publications_schedule_writer_id_fkey" FOREIGN KEY ("schedule_writer_id") REFERENCES "pubsetup_editors"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "editorial_schedule_skips" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "calendar_publication_id" UUID NOT NULL,
    "skip_date" DATE NOT NULL,
    "reason" TEXT,
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "editorial_schedule_skips_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "editorial_schedule_skips_organization_id_brand_id_skip_date_idx" ON "editorial_schedule_skips"("organization_id", "brand_id", "skip_date");
CREATE UNIQUE INDEX "editorial_schedule_skips_calendar_publication_id_skip_date_key" ON "editorial_schedule_skips"("calendar_publication_id", "skip_date");
ALTER TABLE "editorial_schedule_skips" ADD CONSTRAINT "editorial_schedule_skips_calendar_publication_id_fkey" FOREIGN KEY ("calendar_publication_id") REFERENCES "calendar_publications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Organization table: tenant row-level security.
ALTER TABLE "editorial_schedule_skips" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "editorial_schedule_skips" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "editorial_schedule_skips";
CREATE POLICY tenant_isolation ON "editorial_schedule_skips" USING (public.bypass_rls() OR organization_id = public.current_org_id()) WITH CHECK (public.bypass_rls() OR organization_id = public.current_org_id());

-- Backfill: turn the old frequency text into a schedule only where it says unambiguously which days.
-- "Daily (M-F)", "Mon–Fri", "Weekdays", "every trading day" → weekdays, skipping market holidays.
UPDATE "calendar_publications"
SET "publishing_schedule" = jsonb_build_object('kind', 'weekdays', 'holidays', 'skip', 'aheadWeeks', 2, 'timeZone', 'America/New_York')
WHERE "publishing_schedule" IS NULL
  AND "frequency" IS NOT NULL
  AND "frequency" ~* '(\mm\s*[-–/]\s*f\M|mon(day)?\s*(-|–|to|through|thru)\s*fri(day)?|\mweekdays?\M|every\s+(business|trading|market)\s+day|\mtrading\s+days?\M)';

-- Named weekdays ("Weekly on Tuesday", "Tuesdays and Thursdays") → weekly on those days, moved to the next
-- business day on a market holiday. Monthly, every-other-week and quarterly text is left alone (no day of the month).
WITH parsed AS (
  SELECT "id", array_remove(ARRAY[
    CASE WHEN "frequency" ~* '\msun(day)?s?\M' THEN 0 END,
    CASE WHEN "frequency" ~* '\mmon(day)?s?\M' THEN 1 END,
    CASE WHEN "frequency" ~* '\mtue(s|sday)?s?\M' THEN 2 END,
    CASE WHEN "frequency" ~* '\mwed(nesday)?s?\M' THEN 3 END,
    CASE WHEN "frequency" ~* '\mthu(r|rs|rsday)?s?\M' THEN 4 END,
    CASE WHEN "frequency" ~* '\mfri(day)?s?\M' THEN 5 END,
    CASE WHEN "frequency" ~* '\msat(urday)?s?\M' THEN 6 END
  ], NULL) AS days
  FROM "calendar_publications"
  WHERE "publishing_schedule" IS NULL
    AND "frequency" IS NOT NULL
    AND "frequency" !~* '(month|quarter|year|annual|two\s+weeks|bi-?weekly|every\s+other|other\s+week|fortnight)'
)
UPDATE "calendar_publications" c
SET "publishing_schedule" = jsonb_build_object('kind', 'weekly', 'days', to_jsonb(p.days), 'holidays', 'next', 'aheadWeeks', 4, 'timeZone', 'America/New_York')
FROM parsed p
WHERE c."id" = p."id" AND cardinality(p.days) > 0;
-- Everything else ("Daily", "Weekly", "Monthly", "As needed"…) keeps its text in `frequency`: the schedule editor shows
-- it as the old note until someone picks a schedule.
