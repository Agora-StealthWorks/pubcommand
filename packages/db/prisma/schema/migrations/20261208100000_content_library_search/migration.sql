-- Content Library (content_library_notes): soft delete and full-text search.
-- deleted_at: a note is taken back (hidden from search and the console) when the article it came from is removed
-- from every feed, or (voice notes) its source is muted or Learn voice turned off everywhere; writing the same note
-- again brings it back.
-- search_vector: generated from title (A) and body (B), the same as main_brain_notes, so search is indexed.
-- topics and tickers get GIN indexes for array matches. Additive only; the table is small, so the index builds are short.

ALTER TABLE "content_library_notes" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3);

ALTER TABLE "content_library_notes" ADD COLUMN IF NOT EXISTS "search_vector" tsvector GENERATED ALWAYS AS (
  setweight(to_tsvector('english'::regconfig, coalesce("title", '')), 'A') ||
  setweight(to_tsvector('english'::regconfig, left(coalesce("body", ''), 500000)), 'B')
) STORED;

CREATE INDEX IF NOT EXISTS "content_library_notes_search_vector_idx" ON "content_library_notes" USING GIN ("search_vector");
CREATE INDEX IF NOT EXISTS "content_library_notes_topics_idx" ON "content_library_notes" USING GIN ("topics");
CREATE INDEX IF NOT EXISTS "content_library_notes_tickers_idx" ON "content_library_notes" USING GIN ("tickers");
CREATE INDEX IF NOT EXISTS "content_library_notes_deleted_at_updated_at_idx" ON "content_library_notes" ("deleted_at", "updated_at");

-- Indexes for the take-back checks, which count across every organization ("does any feed still hold this story,
-- chart or learn this source?"). The aggregator tables are new and small, so plain CREATE INDEX is quick.
CREATE INDEX IF NOT EXISTS "aggregator_articles_content_hash_idx" ON "aggregator_articles" ("content_hash");
CREATE INDEX IF NOT EXISTS "aggregator_articles_url_idx" ON "aggregator_articles" ("url");
CREATE INDEX IF NOT EXISTS "aggregator_assets_original_url_idx" ON "aggregator_assets" ("original_url");
CREATE INDEX IF NOT EXISTS "aggregator_sources_kind_key_idx" ON "aggregator_sources" ("kind", "key");

-- Learn voice now works only on tracked sources (the Sources page shows the toggle only there), so turn it off on any
-- source that is not tracked. The pipeline already ignored those.
UPDATE "aggregator_feed_sources" SET "learn_voice" = false WHERE "learn_voice" = true AND "state" <> 'TRACKED';
