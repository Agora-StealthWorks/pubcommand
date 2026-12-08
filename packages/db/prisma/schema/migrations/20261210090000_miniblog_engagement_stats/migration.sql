-- Mini-Blog stats: time on page, scroll depth, device, referrer and tracked URL
-- parameters (utm_* and the organization's custom ones) per view; parameters per click.
-- All nullable additions: no rewrite, no data moved.
-- Fail fast (and retry on the next boot) rather than queue page views behind a lock.
SET lock_timeout = '5s';
ALTER TABLE "text_views" ADD COLUMN "params" JSONB;
ALTER TABLE "text_views" ADD COLUMN "referrer_host" TEXT;
ALTER TABLE "text_views" ADD COLUMN "device" TEXT;
ALTER TABLE "text_views" ADD COLUMN "active_ms" INTEGER;
ALTER TABLE "text_views" ADD COLUMN "scroll_pct" INTEGER;
ALTER TABLE "text_link_clicks" ADD COLUMN "params" JSONB;

-- A new Mini-Blog is no longer an SMS one unless someone picks SMS.
ALTER TABLE "text_sites" ALTER COLUMN "medium" SET DEFAULT 'Email';

-- The time-on-page beacon updates the visitor's latest view of a post.
CREATE INDEX "text_views_post_id_visitor_id_created_at_idx" ON "text_views" ("post_id", "visitor_id", "created_at");
-- It covers what the (post_id, visitor_id) index did.
DROP INDEX IF EXISTS "text_views_post_id_visitor_id_idx";
