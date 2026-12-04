-- Schedule categories: a publication's calendar items are an Issue, an Update or a Livestream
-- (modules/editorial/categories.ts). A publication can have one publishing schedule per category, a calendar
-- item's type is its category, and the Editorial planner's slots and skipped dates are per category.

-- 1. Publishing schedules: the stored value becomes { "issue": {…}, "update": {…}, "livestream": {…} } (only the
--    categories that have one). Every existing schedule is the Issue schedule.
UPDATE "calendar_publications"
SET "publishing_schedule" = jsonb_build_object('issue', "publishing_schedule")
WHERE "publishing_schedule" IS NOT NULL
  AND jsonb_typeof("publishing_schedule") = 'object'
  AND "publishing_schedule" ? 'kind';

-- 2. calendar_issues.issue_type (free text, unused) becomes the category, 'issue' by default. Old text saying
--    "Update" or "Livestream" keeps that meaning; everything else (and NULL) is an Issue.
UPDATE "calendar_issues"
SET "issue_type" = CASE
  WHEN lower(btrim("issue_type")) IN ('update', 'updates') THEN 'update'
  WHEN lower(replace(replace(btrim("issue_type"), ' ', ''), '-', '')) IN ('livestream', 'livestreams') THEN 'livestream'
  ELSE 'issue'
END
WHERE "issue_type" IS NULL OR "issue_type" NOT IN ('issue', 'update', 'livestream');

ALTER TABLE "calendar_issues" ALTER COLUMN "issue_type" SET DEFAULT 'issue';
ALTER TABLE "calendar_issues" ALTER COLUMN "issue_type" SET NOT NULL;
ALTER TABLE "calendar_issues" ADD CONSTRAINT "calendar_issues_issue_type_check" CHECK ("issue_type" IN ('issue', 'update', 'livestream'));

-- 3. Skipped dates are per category: existing skips were Issue skips.
ALTER TABLE "editorial_schedule_skips" ADD COLUMN "category" TEXT NOT NULL DEFAULT 'issue';
ALTER TABLE "editorial_schedule_skips" ADD CONSTRAINT "editorial_schedule_skips_category_check" CHECK ("category" IN ('issue', 'update', 'livestream'));
DROP INDEX IF EXISTS "editorial_schedule_skips_calendar_publication_id_skip_date_key";
CREATE UNIQUE INDEX "editorial_schedule_skips_calendar_publication_id_category_s_key" ON "editorial_schedule_skips"("calendar_publication_id", "category", "skip_date");
