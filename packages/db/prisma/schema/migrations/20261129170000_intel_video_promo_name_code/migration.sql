-- Captured videos: an editable promo name and the creative (promo) code that links the promo's stats.
ALTER TABLE "intel_videos" ADD COLUMN "promo_name" TEXT;
ALTER TABLE "intel_videos" ADD COLUMN "creative_code" TEXT;
CREATE INDEX "intel_videos_organization_id_brand_id_creative_code_idx" ON "intel_videos"("organization_id", "brand_id", "creative_code");
