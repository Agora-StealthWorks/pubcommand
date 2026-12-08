-- Mini-Blog custom ads: space ads and space ad stacks per slot, a bottom ad slot
-- (before or after the "Action to take" box), and a reusable ad library per Mini-Blog.
-- Additions only (nullable, or constant defaults: no table rewrite).
SET lock_timeout = '5s';
ALTER TABLE "text_sites" ADD COLUMN "ad_library" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "text_posts" ADD COLUMN "top_ad_custom" JSONB;
ALTER TABLE "text_posts" ADD COLUMN "content_ad_custom" JSONB;
ALTER TABLE "text_posts" ADD COLUMN "bottom_ad" TEXT NOT NULL DEFAULT 'none';
ALTER TABLE "text_posts" ADD COLUMN "bottom_ad_text" TEXT;
ALTER TABLE "text_posts" ADD COLUMN "bottom_ad_link" TEXT;
ALTER TABLE "text_posts" ADD COLUMN "bottom_ad_custom" JSONB;
ALTER TABLE "text_posts" ADD COLUMN "bottom_ad_position" TEXT NOT NULL DEFAULT 'after';
