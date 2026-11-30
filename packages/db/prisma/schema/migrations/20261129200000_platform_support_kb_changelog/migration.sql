-- PubCommand Support (platform level): tutorials, editable audiences, access profiles (agents and
-- read-API keys) with their ElevenLabs sync state, gaps, and the running changelog.
-- Platform tables (no organization_id). All additive.

-- CreateTable
CREATE TABLE "platform_support_articles" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "summary" TEXT NOT NULL DEFAULT '',
    "body" TEXT NOT NULL,
    "module_id" TEXT,
    "category" TEXT NOT NULL DEFAULT 'Apps',
    "audience" TEXT NOT NULL DEFAULT 'platform-wide',
    "generated" BOOLEAN NOT NULL DEFAULT false,
    "order" INTEGER NOT NULL DEFAULT 100,
    "source_path" TEXT NOT NULL,
    "source_hash" TEXT NOT NULL,
    "edited_by_id" UUID,
    "edited_at" TIMESTAMP(3),
    "repo_changed_at" TIMESTAMP(3),
    "pending_title" TEXT,
    "pending_summary" TEXT,
    "pending_body" TEXT,
    "pending_hash" TEXT,
    "archived_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "platform_support_articles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_support_gaps" (
    "id" UUID NOT NULL,
    "question" TEXT NOT NULL,
    "normalized" TEXT NOT NULL,
    "reason" TEXT NOT NULL DEFAULT '',
    "source" TEXT NOT NULL DEFAULT 'manual',
    "count" INTEGER NOT NULL DEFAULT 1,
    "status" TEXT NOT NULL DEFAULT 'open',
    "article_id" UUID,
    "created_by_id" UUID,
    "first_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_at" TIMESTAMP(3),

    CONSTRAINT "platform_support_gaps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_support_audiences" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "order" INTEGER NOT NULL DEFAULT 100,
    "archived_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "platform_support_audiences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_support_profiles" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "audiences" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "key_hash" TEXT,
    "key_prefix" TEXT,
    "key_created_at" TIMESTAMP(3),
    "last_used_at" TIMESTAMP(3),
    "persona_name" TEXT NOT NULL DEFAULT '',
    "remote_agent_id" TEXT,
    "remote_secret_id" TEXT,
    "last_pushed_at" TIMESTAMP(3),
    "last_push_result" JSONB,
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "archived_at" TIMESTAMP(3),

    CONSTRAINT "platform_support_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_support_sync_docs" (
    "id" UUID NOT NULL,
    "profile_id" UUID NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'doc',
    "doc_key" TEXT NOT NULL,
    "name" TEXT NOT NULL DEFAULT '',
    "remote_id" TEXT,
    "content_hash" TEXT NOT NULL DEFAULT '',
    "remote_hash" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "error" TEXT,
    "last_pushed_at" TIMESTAMP(3),

    CONSTRAINT "platform_support_sync_docs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_changelog_entries" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "summary" TEXT NOT NULL,
    "body" TEXT NOT NULL DEFAULT '',
    "apps" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "source_hash" TEXT NOT NULL,
    "archived_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "platform_changelog_entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "platform_support_articles_slug_key" ON "platform_support_articles"("slug");

-- CreateIndex
CREATE INDEX "platform_support_articles_archived_at_category_order_idx" ON "platform_support_articles"("archived_at", "category", "order");

-- CreateIndex
CREATE UNIQUE INDEX "platform_support_gaps_normalized_key" ON "platform_support_gaps"("normalized");

-- CreateIndex
CREATE INDEX "platform_support_gaps_status_last_seen_at_idx" ON "platform_support_gaps"("status", "last_seen_at");

-- CreateIndex
CREATE UNIQUE INDEX "platform_support_audiences_slug_key" ON "platform_support_audiences"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "platform_support_profiles_key_hash_key" ON "platform_support_profiles"("key_hash");

-- CreateIndex
CREATE UNIQUE INDEX "platform_support_sync_docs_profile_id_kind_doc_key_key" ON "platform_support_sync_docs"("profile_id", "kind", "doc_key");

-- CreateIndex
CREATE UNIQUE INDEX "platform_changelog_entries_slug_key" ON "platform_changelog_entries"("slug");

-- CreateIndex
CREATE INDEX "platform_changelog_entries_archived_at_date_idx" ON "platform_changelog_entries"("archived_at", "date");

-- AddForeignKey
ALTER TABLE "platform_support_sync_docs" ADD CONSTRAINT "platform_support_sync_docs_profile_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "platform_support_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- The three starting audiences. Super admins can add, rename and archive audiences in the console.
INSERT INTO "platform_support_audiences" ("id", "slug", "name", "description", "order", "updated_at") VALUES
  (gen_random_uuid(), 'platform-wide', 'Platform Wide', 'All PubCommand users.', 10, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'org-admin', 'Org Admin', 'Admins of an organization (Settings: users, roles and groups, apps, billing, domains, Publication Setup).', 20, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'platform-admin', 'Platform Admin', 'PubCommand staff (the platform console).', 30, CURRENT_TIMESTAMP)
ON CONFLICT ("slug") DO NOTHING;

-- Platform tables: only code running with app.bypass_rls (platformTx) reaches them.
DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['platform_support_articles', 'platform_support_gaps', 'platform_support_audiences', 'platform_support_profiles', 'platform_support_sync_docs', 'platform_changelog_entries']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format('DROP POLICY IF EXISTS platform_only ON %I', table_name);
    EXECUTE format('CREATE POLICY platform_only ON %I USING (public.bypass_rls()) WITH CHECK (public.bypass_rls())', table_name);
  END LOOP;
END $$;
