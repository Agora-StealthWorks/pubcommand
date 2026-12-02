-- iSpy captures (Intel) link experts and lists to the Publications registry by id instead of their own
-- intel_entities rows. All additive: intel_competitors and intel_entities (expert / list) stay, unused.

ALTER TABLE "intel_emails" ADD COLUMN "ispy_guru_ids" UUID[] NOT NULL DEFAULT ARRAY[]::UUID[];
ALTER TABLE "intel_emails" ADD COLUMN "ispy_list_id" UUID;
ALTER TABLE "intel_emails" ADD COLUMN "registry_linked_at" TIMESTAMP(3);
ALTER TABLE "intel_videos" ADD COLUMN "ispy_guru_ids" UUID[] NOT NULL DEFAULT ARRAY[]::UUID[];
ALTER TABLE "intel_videos" ADD COLUMN "registry_linked_at" TIMESTAMP(3);

CREATE INDEX "intel_emails_brand_id_ispy_list_id_idx" ON "intel_emails"("brand_id", "ispy_list_id");
