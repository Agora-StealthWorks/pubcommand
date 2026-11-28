-- A list can link to its Publication Setup record (shown on that publication's Wiki page).
ALTER TABLE "ispy_lists" ADD COLUMN "linked_calendar_publication_id" UUID;
CREATE INDEX "ispy_lists_linked_calendar_publication_id_idx" ON "ispy_lists"("linked_calendar_publication_id");

