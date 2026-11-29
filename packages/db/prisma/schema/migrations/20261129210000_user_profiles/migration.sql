-- User profiles (Your settings, app.<root>/account): position, primary organization, social links,
-- and a profile picture in its own table so loading a user never loads image bytes.
-- user_avatars is a platform table like users (no organization_id, no RLS).
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "position" TEXT;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "primary_organization_id" UUID;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "socials" JSONB;

CREATE TABLE IF NOT EXISTS "user_avatars" (
    "user_id" UUID NOT NULL,
    "mime" TEXT NOT NULL,
    "data" BYTEA NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "user_avatars_pkey" PRIMARY KEY ("user_id")
);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_avatars_user_id_fkey') THEN
    ALTER TABLE "user_avatars" ADD CONSTRAINT "user_avatars_user_id_fkey"
      FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
