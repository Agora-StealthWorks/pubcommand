-- VidRipper Chrome extension: captures from a person's own browser (past Cloudflare), the page screenshot,
-- hero text and the full headline block; and the keys the extension signs in with.
ALTER TABLE "intel_videos" ADD COLUMN "eyebrow" TEXT;
ALTER TABLE "intel_videos" ADD COLUMN "subhead" TEXT;
ALTER TABLE "intel_videos" ADD COLUMN "subhead2" TEXT;
ALTER TABLE "intel_videos" ADD COLUMN "capture_source" TEXT NOT NULL DEFAULT 'paste';
ALTER TABLE "intel_videos" ADD COLUMN "page_screenshot" BYTEA;
ALTER TABLE "intel_videos" ADD COLUMN "page_screenshot_size" INTEGER;
ALTER TABLE "intel_videos" ADD COLUMN "hero_text" TEXT;

CREATE TABLE "intel_capture_tokens" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "prefix" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_used_at" TIMESTAMP(3),
    "revoked_at" TIMESTAMP(3),
    CONSTRAINT "intel_capture_tokens_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "intel_capture_tokens_token_hash_key" ON "intel_capture_tokens"("token_hash");
CREATE INDEX "intel_capture_tokens_organization_id_brand_id_user_id_idx" ON "intel_capture_tokens"("organization_id", "brand_id", "user_id");
ALTER TABLE "intel_capture_tokens" ADD CONSTRAINT "intel_capture_tokens_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "intel_capture_tokens" ADD CONSTRAINT "intel_capture_tokens_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "intel_capture_tokens" ADD CONSTRAINT "intel_capture_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Row-level security for the new tenant table.
ALTER TABLE "intel_capture_tokens" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "intel_capture_tokens" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "intel_capture_tokens";
CREATE POLICY tenant_isolation ON "intel_capture_tokens" USING (public.bypass_rls() OR organization_id = public.current_org_id()) WITH CHECK (public.bypass_rls() OR organization_id = public.current_org_id());
