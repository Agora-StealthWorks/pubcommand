-- Your settings → Appearance: "dark" for the dark theme on PubCommand's own screens. Null = light.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "theme" TEXT;
