-- Round sidebar icons per app (and for Dashboard, AI Agents, Settings), light and dark theme versions.
ALTER TABLE "app_cards" ADD COLUMN IF NOT EXISTS "icon_light_mime" TEXT;
ALTER TABLE "app_cards" ADD COLUMN IF NOT EXISTS "icon_light_data" BYTEA;
ALTER TABLE "app_cards" ADD COLUMN IF NOT EXISTS "icon_dark_mime" TEXT;
ALTER TABLE "app_cards" ADD COLUMN IF NOT EXISTS "icon_dark_data" BYTEA;
