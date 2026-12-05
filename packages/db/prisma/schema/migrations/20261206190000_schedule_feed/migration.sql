-- Schedule feed: a publishing schedule with "Add to Calendar" on puts its slots on the Calendar as real calendar items
-- (calendar_issues), each linked to its schedule (publication, category, date). The schedule JSON carries the switch
-- (addToCalendar); apps/web/src/features/calendar/schedule-feed.ts keeps the linked items in step.

ALTER TABLE "calendar_issues" ADD COLUMN "schedule_publication_id" UUID;
ALTER TABLE "calendar_issues" ADD COLUMN "schedule_category" TEXT;
ALTER TABLE "calendar_issues" ADD COLUMN "schedule_date" DATE;
-- When a person first changed a linked item (title, body, status, date…): from then on the schedule never moves or
-- removes it.
ALTER TABLE "calendar_issues" ADD COLUMN "schedule_touched_at" TIMESTAMP(3);
-- A touched item whose date is no longer on its schedule (or whose schedule stopped adding to the Calendar): it was
-- unlinked and kept, flagged "No longer on the schedule".
ALTER TABLE "calendar_issues" ADD COLUMN "off_schedule_at" TIMESTAMP(3);

ALTER TABLE "calendar_issues" ADD CONSTRAINT "calendar_issues_schedule_publication_id_fkey"
  FOREIGN KEY ("schedule_publication_id") REFERENCES "calendar_publications"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "calendar_issues" ADD CONSTRAINT "calendar_issues_schedule_category_check"
  CHECK ("schedule_category" IS NULL OR "schedule_category" IN ('issue', 'update', 'livestream'));
ALTER TABLE "calendar_issues" ADD CONSTRAINT "calendar_issues_schedule_link_check"
  CHECK (("schedule_publication_id" IS NULL) = ("schedule_category" IS NULL) AND ("schedule_publication_id" IS NULL) = ("schedule_date" IS NULL));

-- One live linked item per schedule slot (also what stops two feed runs at the same moment from doubling a slot).
CREATE UNIQUE INDEX "calendar_issues_schedule_slot_key" ON "calendar_issues" ("schedule_publication_id", "schedule_category", "schedule_date")
  WHERE "schedule_publication_id" IS NOT NULL AND "deleted_at" IS NULL;

-- Clears the whole link when its key is cleared (a deleted publication). A person changing a linked item marks it touched; a person removing one records a skip for its date, so the feed
-- does not create it again. Writes that are not a person (the feed, registry guru/list merges and removals) set
-- app.schedule_feed = 'on' in their transaction. publication_code is not watched: a code rename rewrites it and the feed
-- follows the publication's code anyway.
CREATE OR REPLACE FUNCTION public.calendar_issues_schedule_touch() RETURNS trigger
LANGUAGE plpgsql AS $fn$
BEGIN
  -- The link is all three columns or none: when the publication goes (ON DELETE SET NULL clears only the key), the
  -- category and date go with it.
  IF NEW."schedule_publication_id" IS NULL THEN
    NEW."schedule_category" := NULL;
    NEW."schedule_date" := NULL;
  END IF;
  IF OLD."schedule_publication_id" IS NULL OR coalesce(current_setting('app.schedule_feed', true), '') = 'on' THEN
    RETURN NEW;
  END IF;
  IF NEW."deleted_at" IS NOT NULL AND OLD."deleted_at" IS NULL THEN
    INSERT INTO "editorial_schedule_skips" ("id", "organization_id", "brand_id", "calendar_publication_id", "category", "skip_date", "reason", "created_by_id", "created_at")
    VALUES (gen_random_uuid(), OLD."organization_id", OLD."brand_id", OLD."schedule_publication_id", OLD."schedule_category", OLD."schedule_date", 'Removed from the Calendar', NEW."updated_by_id", now())
    ON CONFLICT DO NOTHING;
  END IF;
  IF NEW."schedule_touched_at" IS NULL AND (
       NEW."title" IS DISTINCT FROM OLD."title"
    OR NEW."subject_lines" IS DISTINCT FROM OLD."subject_lines"
    OR NEW."status" IS DISTINCT FROM OLD."status"
    OR NEW."issue_type" IS DISTINCT FROM OLD."issue_type"
    OR NEW."writer" IS DISTINCT FROM OLD."writer"
    OR NEW."body" IS DISTINCT FROM OLD."body"
    OR NEW."notes" IS DISTINCT FROM OLD."notes"
    OR NEW."website_link" IS DISTINCT FROM OLD."website_link"
    OR NEW."cta_link" IS DISTINCT FROM OLD."cta_link"
    OR NEW."offer" IS DISTINCT FROM OLD."offer"
    OR NEW."tickers" IS DISTINCT FROM OLD."tickers"
    OR NEW."promo_project_id" IS DISTINCT FROM OLD."promo_project_id"
    OR NEW."calendar_promo_id" IS DISTINCT FROM OLD."calendar_promo_id"
    OR NEW."guru_id" IS DISTINCT FROM OLD."guru_id"
    OR NEW."list_id" IS DISTINCT FROM OLD."list_id"
    OR NEW."mail_date" IS DISTINCT FROM OLD."mail_date"
    OR NEW."deleted_at" IS DISTINCT FROM OLD."deleted_at"
  ) THEN
    NEW."schedule_touched_at" := now();
  END IF;
  RETURN NEW;
END;
$fn$;

CREATE TRIGGER "calendar_issues_schedule_touch" BEFORE UPDATE ON "calendar_issues"
  FOR EACH ROW EXECUTE FUNCTION public.calendar_issues_schedule_touch();
