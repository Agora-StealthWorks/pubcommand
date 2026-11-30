-- VidRipper and captured emails: the iSpy publisher (and, for internal publishers, brand and publication) a video promo belongs to, and its headline.
ALTER TABLE "intel_videos" ADD COLUMN "ispy_publisher_id" UUID;
ALTER TABLE "intel_videos" ADD COLUMN "publisher_name" TEXT;
ALTER TABLE "intel_videos" ADD COLUMN "publisher_matched_by" TEXT;
ALTER TABLE "intel_videos" ADD COLUMN "assigned_organization_id" UUID;
ALTER TABLE "intel_videos" ADD COLUMN "assigned_brand_id" UUID;
ALTER TABLE "intel_videos" ADD COLUMN "assigned_brand_name" TEXT;
ALTER TABLE "intel_videos" ADD COLUMN "assigned_publication_id" UUID;
ALTER TABLE "intel_videos" ADD COLUMN "assigned_publication_name" TEXT;
ALTER TABLE "intel_videos" ADD COLUMN "assigned_publication_code" TEXT;
ALTER TABLE "intel_videos" ADD COLUMN "headline" TEXT;
ALTER TABLE "intel_videos" ADD COLUMN "headline_source" TEXT;
CREATE INDEX "intel_videos_assigned_publication_id_idx" ON "intel_videos"("assigned_publication_id");

-- Captured emails use the same iSpy publisher list.
ALTER TABLE "intel_emails" ADD COLUMN "ispy_publisher_id" UUID;
ALTER TABLE "intel_emails" ADD COLUMN "publisher_name" TEXT;
ALTER TABLE "intel_emails" ADD COLUMN "publisher_matched_by" TEXT;
ALTER TABLE "intel_emails" ADD COLUMN "assigned_organization_id" UUID;
ALTER TABLE "intel_emails" ADD COLUMN "assigned_brand_id" UUID;
ALTER TABLE "intel_emails" ADD COLUMN "assigned_brand_name" TEXT;
ALTER TABLE "intel_emails" ADD COLUMN "assigned_publication_id" UUID;
ALTER TABLE "intel_emails" ADD COLUMN "assigned_publication_name" TEXT;
ALTER TABLE "intel_emails" ADD COLUMN "assigned_publication_code" TEXT;
CREATE INDEX "intel_emails_organization_id_brand_id_ispy_publisher_id_idx" ON "intel_emails"("organization_id", "brand_id", "ispy_publisher_id");
