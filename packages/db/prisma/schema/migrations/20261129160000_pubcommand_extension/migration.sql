-- The PubCommand browser extension signs in as a person (one key per sign-in, any of their organizations),
-- replacing the per-brand VidRipper extension keys of 20261129060000 (never used: that extension is retired).
DROP TABLE IF EXISTS "intel_capture_tokens";

CREATE TABLE "extension_tokens" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "prefix" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_used_at" TIMESTAMP(3),
    "revoked_at" TIMESTAMP(3),
    CONSTRAINT "extension_tokens_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "extension_tokens_token_hash_key" ON "extension_tokens"("token_hash");
CREATE INDEX "extension_tokens_user_id_idx" ON "extension_tokens"("user_id");
ALTER TABLE "extension_tokens" ADD CONSTRAINT "extension_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Platform table: only code running with app.bypass_rls reaches it.
ALTER TABLE "extension_tokens" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "extension_tokens" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_only ON "extension_tokens";
CREATE POLICY platform_only ON "extension_tokens" USING (public.bypass_rls()) WITH CHECK (public.bypass_rls());
