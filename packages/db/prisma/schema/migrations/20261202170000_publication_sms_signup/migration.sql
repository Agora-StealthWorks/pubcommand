-- Publication Setup → Integrations: each publication's own SMS signup account (the Oxford Group
-- SMS signup API that feeds Iterable). Funnel SMS forms pick a publication and send sign-ups there.
ALTER TABLE "calendar_publications" ADD COLUMN IF NOT EXISTS "sms_enabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "calendar_publications" ADD COLUMN IF NOT EXISTS "sms_api_url" TEXT;
ALTER TABLE "calendar_publications" ADD COLUMN IF NOT EXISTS "sms_system" TEXT;
ALTER TABLE "calendar_publications" ADD COLUMN IF NOT EXISTS "sms_list_codes" TEXT;
ALTER TABLE "calendar_publications" ADD COLUMN IF NOT EXISTS "sms_source_code" TEXT;
ALTER TABLE "calendar_publications" ADD COLUMN IF NOT EXISTS "sms_campaign_name" TEXT;
ALTER TABLE "calendar_publications" ADD COLUMN IF NOT EXISTS "sms_company_name" TEXT;
ALTER TABLE "calendar_publications" ADD COLUMN IF NOT EXISTS "sms_program_name" TEXT;
ALTER TABLE "calendar_publications" ADD COLUMN IF NOT EXISTS "sms_privacy_url" TEXT;
ALTER TABLE "calendar_publications" ADD COLUMN IF NOT EXISTS "sms_terms_url" TEXT;

-- The publication whose SMS account a form sends to, plus optional per-form overrides.
ALTER TABLE "funnel_sms_forms" ADD COLUMN IF NOT EXISTS "publication_id" UUID;
ALTER TABLE "funnel_sms_forms" ADD COLUMN IF NOT EXISTS "list_codes" TEXT NOT NULL DEFAULT '';
ALTER TABLE "funnel_sms_forms" ADD COLUMN IF NOT EXISTS "source_code" TEXT NOT NULL DEFAULT '';
ALTER TABLE "funnel_sms_forms" ADD COLUMN IF NOT EXISTS "campaign_name" TEXT NOT NULL DEFAULT '';
DO $$ BEGIN
  ALTER TABLE "funnel_sms_forms" ADD CONSTRAINT "funnel_sms_forms_publication_id_fkey" FOREIGN KEY ("publication_id") REFERENCES "calendar_publications"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE INDEX IF NOT EXISTS "funnel_sms_forms_publication_id_idx" ON "funnel_sms_forms"("publication_id");

-- Whether each sign-up reached the publication's SMS system. Null = not sent (no publication picked).
ALTER TABLE "funnel_sms_optins" ADD COLUMN IF NOT EXISTS "delivery_status" TEXT;
ALTER TABLE "funnel_sms_optins" ADD COLUMN IF NOT EXISTS "delivery_message" TEXT;
ALTER TABLE "funnel_sms_optins" ADD COLUMN IF NOT EXISTS "delivered_at" TIMESTAMP(3);
