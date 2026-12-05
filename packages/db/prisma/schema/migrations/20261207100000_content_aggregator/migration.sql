-- Content Aggregator (module "aggregator", modules/aggregator): topic feeds of articles collected by AI agents,
-- plus the Content Library (content_library_notes), a platform Brain area not tied to any organization.
-- Research Extractor projects gain a kind (PROMO | EDITORIAL) and an optional link to a feed. Additive only.

-- AlterTable
ALTER TABLE "research_projects" ADD COLUMN     "feed_id" UUID,
ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'PROMO';

-- CreateTable
CREATE TABLE "aggregator_feeds" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "owner_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "brief" JSONB NOT NULL DEFAULT '{}',
    "visibility" TEXT NOT NULL DEFAULT 'PRIVATE',
    "frequency" TEXT NOT NULL DEFAULT 'EVERY_6H',
    "next_run_at" TIMESTAMP(3),
    "last_run_at" TIMESTAMP(3),
    "ends_at" TIMESTAMP(3),
    "scan_x" BOOLEAN NOT NULL DEFAULT false,
    "collect_charts" BOOLEAN NOT NULL DEFAULT true,
    "engine" TEXT NOT NULL DEFAULT 'PUBCOMMAND',
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "digest_hour" INTEGER NOT NULL DEFAULT 7,
    "history_status" TEXT NOT NULL DEFAULT 'NONE',
    "history_from" TIMESTAMP(3),
    "history_cursor" INTEGER NOT NULL DEFAULT 0,
    "history_error" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "aggregator_feeds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "aggregator_shares" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "feed_id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "permission" TEXT NOT NULL DEFAULT 'view',
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "aggregator_shares_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "aggregator_sources" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'site',
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "homepage" TEXT,
    "discovered_by" TEXT NOT NULL DEFAULT 'agent',
    "login_id" UUID,
    "last_visited_at" TIMESTAMP(3),
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "aggregator_sources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "aggregator_feed_sources" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "feed_id" UUID NOT NULL,
    "source_id" UUID NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'SUGGESTED',
    "learn_voice" BOOLEAN NOT NULL DEFAULT false,
    "article_count" INTEGER NOT NULL DEFAULT 0,
    "muted_at" TIMESTAMP(3),
    "muted_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "aggregator_feed_sources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "aggregator_articles" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "feed_id" UUID NOT NULL,
    "source_id" UUID,
    "url" TEXT,
    "content_hash" TEXT,
    "title" TEXT NOT NULL,
    "big_idea" TEXT NOT NULL DEFAULT '',
    "summary" TEXT NOT NULL DEFAULT '',
    "full_text" TEXT NOT NULL DEFAULT '',
    "author" TEXT,
    "published_at" TIMESTAMP(3),
    "detected_via" TEXT NOT NULL DEFAULT 'web_search',
    "read_via" TEXT,
    "tickers" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "error" TEXT,
    "added_by_id" UUID,
    "run_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "aggregator_articles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "aggregator_data_types" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "feed_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "origin" TEXT NOT NULL DEFAULT 'AI',
    "merged_into_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "aggregator_data_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "aggregator_article_types" (
    "organization_id" UUID NOT NULL,
    "article_id" UUID NOT NULL,
    "data_type_id" UUID NOT NULL,

    CONSTRAINT "aggregator_article_types_pkey" PRIMARY KEY ("article_id","data_type_id")
);

-- CreateTable
CREATE TABLE "aggregator_assets" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "feed_id" UUID NOT NULL,
    "article_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "original_url" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "caption" TEXT NOT NULL DEFAULT '',
    "description" TEXT NOT NULL DEFAULT '',
    "tickers" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "aggregator_assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "aggregator_digests" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "feed_id" UUID NOT NULL,
    "day" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "article_ids" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "aggregator_digests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "aggregator_runs" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "feed_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'RUNNING',
    "found" INTEGER NOT NULL DEFAULT 0,
    "added" INTEGER NOT NULL DEFAULT 0,
    "duplicates" INTEGER NOT NULL DEFAULT 0,
    "failed" INTEGER NOT NULL DEFAULT 0,
    "note" TEXT,
    "error" TEXT,
    "started_by_id" UUID,
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMP(3),

    CONSTRAINT "aggregator_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "aggregator_logins" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "owner_id" UUID NOT NULL,
    "domain" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "login_url" TEXT,
    "user_field" TEXT,
    "pass_field" TEXT,
    "username_cipher" TEXT,
    "secret_cipher" TEXT NOT NULL,
    "session_cipher" TEXT,
    "hint" TEXT NOT NULL DEFAULT '',
    "shared_with_org" BOOLEAN NOT NULL DEFAULT false,
    "last_ok_at" TIMESTAMP(3),
    "last_error" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "aggregator_logins_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "aggregator_settings" (
    "organization_id" UUID NOT NULL,
    "default_engine" TEXT NOT NULL DEFAULT 'PUBCOMMAND',
    "monthly_article_cap" INTEGER NOT NULL DEFAULT 3000,
    "grok_instructions" TEXT NOT NULL DEFAULT '',
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "aggregator_settings_pkey" PRIMARY KEY ("organization_id")
);

-- CreateTable
CREATE TABLE "content_library_notes" (
    "id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "topics" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "tickers" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "source_url" TEXT,
    "source_key" TEXT,
    "origin_ref" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "content_library_notes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "aggregator_feeds_organization_id_deleted_at_updated_at_idx" ON "aggregator_feeds"("organization_id", "deleted_at", "updated_at");

-- CreateIndex
CREATE INDEX "aggregator_feeds_owner_id_idx" ON "aggregator_feeds"("owner_id");

-- CreateIndex
CREATE INDEX "aggregator_feeds_status_next_run_at_idx" ON "aggregator_feeds"("status", "next_run_at");

-- CreateIndex
CREATE INDEX "aggregator_shares_organization_id_email_idx" ON "aggregator_shares"("organization_id", "email");

-- CreateIndex
CREATE UNIQUE INDEX "aggregator_shares_feed_id_email_key" ON "aggregator_shares"("feed_id", "email");

-- CreateIndex
CREATE UNIQUE INDEX "aggregator_sources_organization_id_kind_key_key" ON "aggregator_sources"("organization_id", "kind", "key");

-- CreateIndex
CREATE INDEX "aggregator_feed_sources_organization_id_feed_id_state_idx" ON "aggregator_feed_sources"("organization_id", "feed_id", "state");

-- CreateIndex
CREATE UNIQUE INDEX "aggregator_feed_sources_feed_id_source_id_key" ON "aggregator_feed_sources"("feed_id", "source_id");

-- CreateIndex
CREATE INDEX "aggregator_articles_organization_id_feed_id_created_at_idx" ON "aggregator_articles"("organization_id", "feed_id", "created_at");

-- CreateIndex
CREATE INDEX "aggregator_articles_feed_id_content_hash_idx" ON "aggregator_articles"("feed_id", "content_hash");

-- CreateIndex
CREATE INDEX "aggregator_articles_source_id_idx" ON "aggregator_articles"("source_id");

-- CreateIndex
CREATE UNIQUE INDEX "aggregator_articles_feed_id_url_key" ON "aggregator_articles"("feed_id", "url");

-- CreateIndex
CREATE INDEX "aggregator_data_types_organization_id_feed_id_idx" ON "aggregator_data_types"("organization_id", "feed_id");

-- CreateIndex
CREATE UNIQUE INDEX "aggregator_data_types_feed_id_name_key" ON "aggregator_data_types"("feed_id", "name");

-- CreateIndex
CREATE INDEX "aggregator_article_types_data_type_id_idx" ON "aggregator_article_types"("data_type_id");

-- CreateIndex
CREATE INDEX "aggregator_assets_organization_id_feed_id_created_at_idx" ON "aggregator_assets"("organization_id", "feed_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "aggregator_assets_article_id_original_url_key" ON "aggregator_assets"("article_id", "original_url");

-- CreateIndex
CREATE INDEX "aggregator_digests_organization_id_feed_id_idx" ON "aggregator_digests"("organization_id", "feed_id");

-- CreateIndex
CREATE UNIQUE INDEX "aggregator_digests_feed_id_day_key" ON "aggregator_digests"("feed_id", "day");

-- CreateIndex
CREATE INDEX "aggregator_runs_organization_id_feed_id_started_at_idx" ON "aggregator_runs"("organization_id", "feed_id", "started_at");

-- CreateIndex
CREATE UNIQUE INDEX "aggregator_logins_organization_id_owner_id_domain_key" ON "aggregator_logins"("organization_id", "owner_id", "domain");

-- CreateIndex
CREATE UNIQUE INDEX "content_library_notes_origin_ref_key" ON "content_library_notes"("origin_ref");

-- CreateIndex
CREATE INDEX "content_library_notes_kind_created_at_idx" ON "content_library_notes"("kind", "created_at");

-- CreateIndex
CREATE INDEX "content_library_notes_source_key_idx" ON "content_library_notes"("source_key");

-- CreateIndex
CREATE INDEX "research_projects_feed_id_idx" ON "research_projects"("feed_id");

-- AddForeignKey
ALTER TABLE "aggregator_shares" ADD CONSTRAINT "aggregator_shares_feed_id_fkey" FOREIGN KEY ("feed_id") REFERENCES "aggregator_feeds"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "aggregator_sources" ADD CONSTRAINT "aggregator_sources_login_id_fkey" FOREIGN KEY ("login_id") REFERENCES "aggregator_logins"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "aggregator_feed_sources" ADD CONSTRAINT "aggregator_feed_sources_feed_id_fkey" FOREIGN KEY ("feed_id") REFERENCES "aggregator_feeds"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "aggregator_feed_sources" ADD CONSTRAINT "aggregator_feed_sources_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "aggregator_sources"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "aggregator_articles" ADD CONSTRAINT "aggregator_articles_feed_id_fkey" FOREIGN KEY ("feed_id") REFERENCES "aggregator_feeds"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "aggregator_articles" ADD CONSTRAINT "aggregator_articles_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "aggregator_sources"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "aggregator_data_types" ADD CONSTRAINT "aggregator_data_types_feed_id_fkey" FOREIGN KEY ("feed_id") REFERENCES "aggregator_feeds"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "aggregator_article_types" ADD CONSTRAINT "aggregator_article_types_article_id_fkey" FOREIGN KEY ("article_id") REFERENCES "aggregator_articles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "aggregator_article_types" ADD CONSTRAINT "aggregator_article_types_data_type_id_fkey" FOREIGN KEY ("data_type_id") REFERENCES "aggregator_data_types"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "aggregator_assets" ADD CONSTRAINT "aggregator_assets_article_id_fkey" FOREIGN KEY ("article_id") REFERENCES "aggregator_articles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "aggregator_digests" ADD CONSTRAINT "aggregator_digests_feed_id_fkey" FOREIGN KEY ("feed_id") REFERENCES "aggregator_feeds"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "aggregator_runs" ADD CONSTRAINT "aggregator_runs_feed_id_fkey" FOREIGN KEY ("feed_id") REFERENCES "aggregator_feeds"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "research_projects" ADD CONSTRAINT "research_projects_feed_id_fkey" FOREIGN KEY ("feed_id") REFERENCES "aggregator_feeds"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Composite keys so the database itself refuses a link to another organization's record (as promo_projects).
CREATE UNIQUE INDEX "aggregator_feeds_id_organization_id_key" ON "aggregator_feeds"("id", "organization_id");
CREATE UNIQUE INDEX "aggregator_sources_id_organization_id_key" ON "aggregator_sources"("id", "organization_id");
CREATE UNIQUE INDEX "aggregator_articles_id_organization_id_key" ON "aggregator_articles"("id", "organization_id");
CREATE UNIQUE INDEX "aggregator_data_types_id_organization_id_key" ON "aggregator_data_types"("id", "organization_id");
CREATE UNIQUE INDEX "aggregator_logins_id_organization_id_key" ON "aggregator_logins"("id", "organization_id");
CREATE INDEX "aggregator_feeds_brand_id_idx" ON "aggregator_feeds"("brand_id");
CREATE INDEX "aggregator_sources_login_id_idx" ON "aggregator_sources"("login_id");
CREATE INDEX "aggregator_feed_sources_source_id_idx" ON "aggregator_feed_sources"("source_id");
CREATE INDEX "aggregator_runs_feed_id_idx" ON "aggregator_runs"("feed_id");
ALTER TABLE "aggregator_shares" ADD CONSTRAINT "aggregator_shares_feed_org_fkey" FOREIGN KEY ("feed_id", "organization_id") REFERENCES "aggregator_feeds"("id", "organization_id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "aggregator_feed_sources" ADD CONSTRAINT "aggregator_feed_sources_feed_org_fkey" FOREIGN KEY ("feed_id", "organization_id") REFERENCES "aggregator_feeds"("id", "organization_id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "aggregator_feed_sources" ADD CONSTRAINT "aggregator_feed_sources_source_org_fkey" FOREIGN KEY ("source_id", "organization_id") REFERENCES "aggregator_sources"("id", "organization_id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "aggregator_articles" ADD CONSTRAINT "aggregator_articles_feed_org_fkey" FOREIGN KEY ("feed_id", "organization_id") REFERENCES "aggregator_feeds"("id", "organization_id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "aggregator_articles" ADD CONSTRAINT "aggregator_articles_source_org_fkey" FOREIGN KEY ("source_id", "organization_id") REFERENCES "aggregator_sources"("id", "organization_id") ON DELETE SET NULL ("source_id") ON UPDATE NO ACTION;
ALTER TABLE "aggregator_data_types" ADD CONSTRAINT "aggregator_data_types_feed_org_fkey" FOREIGN KEY ("feed_id", "organization_id") REFERENCES "aggregator_feeds"("id", "organization_id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "aggregator_article_types" ADD CONSTRAINT "aggregator_article_types_article_org_fkey" FOREIGN KEY ("article_id", "organization_id") REFERENCES "aggregator_articles"("id", "organization_id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "aggregator_article_types" ADD CONSTRAINT "aggregator_article_types_data_type_org_fkey" FOREIGN KEY ("data_type_id", "organization_id") REFERENCES "aggregator_data_types"("id", "organization_id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "aggregator_assets" ADD CONSTRAINT "aggregator_assets_article_org_fkey" FOREIGN KEY ("article_id", "organization_id") REFERENCES "aggregator_articles"("id", "organization_id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "aggregator_assets" ADD CONSTRAINT "aggregator_assets_feed_org_fkey" FOREIGN KEY ("feed_id", "organization_id") REFERENCES "aggregator_feeds"("id", "organization_id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "aggregator_digests" ADD CONSTRAINT "aggregator_digests_feed_org_fkey" FOREIGN KEY ("feed_id", "organization_id") REFERENCES "aggregator_feeds"("id", "organization_id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "aggregator_runs" ADD CONSTRAINT "aggregator_runs_feed_org_fkey" FOREIGN KEY ("feed_id", "organization_id") REFERENCES "aggregator_feeds"("id", "organization_id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "aggregator_sources" ADD CONSTRAINT "aggregator_sources_login_org_fkey" FOREIGN KEY ("login_id", "organization_id") REFERENCES "aggregator_logins"("id", "organization_id") ON DELETE SET NULL ("login_id") ON UPDATE NO ACTION;
ALTER TABLE "research_projects" ADD CONSTRAINT "research_projects_feed_org_fkey" FOREIGN KEY ("feed_id", "organization_id") REFERENCES "aggregator_feeds"("id", "organization_id") ON DELETE SET NULL ("feed_id") ON UPDATE NO ACTION;

-- Tenant foreign keys (no Prisma relations on shared models).
ALTER TABLE "aggregator_feeds" ADD CONSTRAINT "aggregator_feeds_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "aggregator_feeds" ADD CONSTRAINT "aggregator_feeds_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "aggregator_logins" ADD CONSTRAINT "aggregator_logins_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['aggregator_feeds', 'aggregator_shares', 'aggregator_sources', 'aggregator_feed_sources', 'aggregator_articles', 'aggregator_data_types', 'aggregator_article_types', 'aggregator_assets', 'aggregator_digests', 'aggregator_runs', 'aggregator_logins', 'aggregator_settings']
  LOOP
    EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE', table_name, table_name || '_organization_id_fkey');
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', table_name);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (public.bypass_rls() OR organization_id = public.current_org_id()) WITH CHECK (public.bypass_rls() OR organization_id = public.current_org_id())', table_name);
  END LOOP;
END $$;

-- Content Library: platform only. No organization can read it; only contentLibrary() (bypass) can.
ALTER TABLE "content_library_notes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "content_library_notes" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_only ON "content_library_notes";
CREATE POLICY platform_only ON "content_library_notes" USING (public.bypass_rls()) WITH CHECK (public.bypass_rls());

-- Existing research projects: those already tied to a promo project or a Big Idea stay PROMO, the rest become EDITORIAL,
-- so no existing project is asked for a promo link it never had.
DO $$
BEGIN
  PERFORM set_config('app.bypass_rls', 'on', true);
  UPDATE research_projects SET kind = 'EDITORIAL' WHERE promo_project_id IS NULL AND idea_id IS NULL;
END $$;

-- Access: everyone who can use Research Extractor gets the Content Aggregator, at the same level.
DO $$
BEGIN
  PERFORM set_config('app.bypass_rls', 'on', true);

  INSERT INTO plan_modules (plan_id, module_id)
  SELECT plan_id, 'aggregator' FROM plan_modules WHERE module_id = 'research'
  ON CONFLICT DO NOTHING;

  INSERT INTO organization_modules (organization_id, module_id, enabled)
  SELECT organization_id, 'aggregator', enabled FROM organization_modules WHERE module_id = 'research'
  ON CONFLICT DO NOTHING;

  INSERT INTO organization_app_access (organization_id, module_id, access, updated_by_id, updated_at)
  SELECT organization_id, 'aggregator', access, updated_by_id, CURRENT_TIMESTAMP FROM organization_app_access WHERE module_id = 'research'
  ON CONFLICT DO NOTHING;

  INSERT INTO member_app_access (organization_id, user_id, module_id, level, updated_by_id, updated_at)
  SELECT organization_id, user_id, 'aggregator', level, updated_by_id, CURRENT_TIMESTAMP FROM member_app_access WHERE module_id = 'research'
  ON CONFLICT DO NOTHING;

  INSERT INTO role_permissions (id, organization_id, role_id, permission, effect)
  SELECT gen_random_uuid(), organization_id, role_id, CASE permission WHEN 'research.read' THEN 'aggregator.read' ELSE 'aggregator.write' END, effect
  FROM role_permissions WHERE permission IN ('research.read', 'research.write')
  ON CONFLICT (role_id, permission) DO NOTHING;

  INSERT INTO exclusions (id, organization_id, permission, user_id, role_id, brand_id, workspace_id, reason, created_at)
  SELECT gen_random_uuid(), organization_id, CASE permission WHEN 'research.read' THEN 'aggregator.read' ELSE 'aggregator.write' END, user_id, role_id, brand_id, workspace_id, reason, CURRENT_TIMESTAMP
  FROM exclusions WHERE permission IN ('research.read', 'research.write');

  -- Platform role templates: the same copy, so the boot sync does not take the role grants above away again.
  INSERT INTO platform_role_template_grants (template_id, permission)
  SELECT template_id, CASE permission WHEN 'research.read' THEN 'aggregator.read' ELSE 'aggregator.write' END
  FROM platform_role_template_grants WHERE permission IN ('research.read', 'research.write')
  ON CONFLICT DO NOTHING;

  -- A role customized for Research Extractor is customized for Content Aggregator too, so the boot role sync keeps the copied grants.
  INSERT INTO role_app_overrides (organization_id, role_id, module_id, updated_by_id, updated_at)
  SELECT organization_id, role_id, 'aggregator', updated_by_id, CURRENT_TIMESTAMP
  FROM role_app_overrides WHERE module_id = 'research'
  ON CONFLICT DO NOTHING;

  -- Groups that give Research Extractor give Content Aggregator at the same level.
  INSERT INTO user_group_apps (organization_id, group_id, module_id, level)
  SELECT organization_id, group_id, 'aggregator', level
  FROM user_group_apps WHERE module_id = 'research'
  ON CONFLICT DO NOTHING;
  INSERT INTO platform_user_group_apps (group_id, module_id, level)
  SELECT group_id, 'aggregator', level
  FROM platform_user_group_apps WHERE module_id = 'research'
  ON CONFLICT DO NOTHING;

  -- Admin → Plans → Default apps: a niche whose new organizations start with Research Extractor on also starts with Content Aggregator on.
  UPDATE platform_settings ps
  SET value = (
    SELECT jsonb_object_agg(
      k,
      CASE
        WHEN k = 'byNiche' AND jsonb_typeof(v) = 'object' THEN (
          SELECT coalesce(jsonb_object_agg(n, CASE WHEN jsonb_typeof(l) = 'array' AND l ? 'research' AND NOT l ? 'aggregator' THEN l || '"aggregator"'::jsonb ELSE l END), '{}'::jsonb)
          FROM jsonb_each(v) AS niches(n, l)
        )
        WHEN k = 'enabled' AND jsonb_typeof(v) = 'array' AND v ? 'research' AND NOT v ? 'aggregator' THEN v || '"aggregator"'::jsonb
        ELSE v
      END
    )
    FROM jsonb_each(ps.value) AS entries(k, v)
  )
  WHERE ps.key = 'default_apps' AND jsonb_typeof(ps.value) = 'object' AND ps.value <> '{}'::jsonb;
END $$;
