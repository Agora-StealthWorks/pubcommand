-- Promo Analyzer: an organization may share the promos it has already sent with other organizations
-- (Settings → General). Both default on; sharing also needs the platform setting (platform_settings
-- "promo_model.share_sent_promos", default on). Additive only.
ALTER TABLE "org_settings" ADD COLUMN IF NOT EXISTS "share_sent_promos" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "org_settings" ADD COLUMN IF NOT EXISTS "share_sent_promo_copy" BOOLEAN NOT NULL DEFAULT true;
