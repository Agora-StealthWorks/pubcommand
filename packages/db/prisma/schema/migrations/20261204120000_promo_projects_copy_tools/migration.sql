-- Promo projects and Copy tools, step 1 of the Calendar redo (docs/DATA-MODEL.md "Promo projects, drafts and Copy tools").
-- Additive only: new tables, new nullable columns, promos.lifecycle (default 'live', so every existing promo is
-- unchanged). Nothing in the app reads these yet; calendar_promos stays the Calendar's promo table until the switch-over.

ALTER TABLE "calendar_events" ADD COLUMN     "promo_project_id" UUID;

ALTER TABLE "calendar_issues" ADD COLUMN     "promo_project_id" UUID;

ALTER TABLE "promos" ADD COLUMN     "lifecycle" TEXT NOT NULL DEFAULT 'live';

ALTER TABLE "research_projects" ADD COLUMN     "idea_id" UUID,
ADD COLUMN     "promo_project_id" UUID;

CREATE TABLE "promo_project_stages" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "color" TEXT NOT NULL DEFAULT '#7f77dd',
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_launch" BOOLEAN NOT NULL DEFAULT false,
    "opens_copy" BOOLEAN NOT NULL DEFAULT false,
    "is_closed" BOOLEAN NOT NULL DEFAULT false,
    "auto_analyze" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "promo_project_stages_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "promo_projects" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "promo_id" UUID NOT NULL,
    "stage_id" UUID NOT NULL,
    "stage_changed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "copy_opened_at" TIMESTAMP(3),
    "owner_id" UUID,
    "format" TEXT,
    "targeted_date" DATE,
    "launch_date" DATE,
    "launch_estimated" BOOLEAN NOT NULL DEFAULT false,
    "hotlist_page_url" TEXT,
    "promo_file_url" TEXT,
    "copy_platform_url" TEXT,
    "notes" TEXT,
    "launch_event_id" UUID,
    "launch_event_created" BOOLEAN NOT NULL DEFAULT false,
    "launched_at" TIMESTAMP(3),
    "legacy_calendar_promo_id" UUID,
    "created_by_id" UUID,
    "updated_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "promo_projects_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "promo_project_people" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'viewer',
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "promo_project_people_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "promo_project_activity" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "field" TEXT,
    "from_value" TEXT,
    "to_value" TEXT,
    "note" TEXT,
    "actor_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "promo_project_activity_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "promo_drafts" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "version_no" INTEGER NOT NULL,
    "label" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "word_count" INTEGER NOT NULL DEFAULT 0,
    "filename" TEXT,
    "file_key" TEXT,
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "promo_drafts_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "copy_ideas" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "owner_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL DEFAULT '',
    "publication_id" UUID,
    "status" TEXT NOT NULL DEFAULT 'new',
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "copy_ideas_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "copy_platforms" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "author_id" UUID,
    "idea_id" UUID,
    "project_id" UUID,
    "version_no" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "working_title" TEXT,
    "publication_id" UUID,
    "platform_date" DATE,
    "sections" JSONB NOT NULL DEFAULT '{}',
    "sent_at" TIMESTAMP(3),
    "sent_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "copy_platforms_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "copy_platform_gurus" (
    "organization_id" UUID NOT NULL,
    "platform_id" UUID NOT NULL,
    "guru_id" UUID NOT NULL,

    CONSTRAINT "copy_platform_gurus_pkey" PRIMARY KEY ("platform_id","guru_id")
);

CREATE INDEX "promo_project_stages_organization_id_sort_order_idx" ON "promo_project_stages"("organization_id", "sort_order");

CREATE UNIQUE INDEX "promo_project_stages_organization_id_name_key" ON "promo_project_stages"("organization_id", "name");

CREATE UNIQUE INDEX "promo_project_stages_id_organization_id_key" ON "promo_project_stages"("id", "organization_id");

CREATE UNIQUE INDEX "promo_projects_promo_id_key" ON "promo_projects"("promo_id");

CREATE UNIQUE INDEX "promo_projects_legacy_calendar_promo_id_key" ON "promo_projects"("legacy_calendar_promo_id");

CREATE INDEX "promo_projects_organization_id_brand_id_stage_id_idx" ON "promo_projects"("organization_id", "brand_id", "stage_id");

CREATE INDEX "promo_projects_organization_id_launch_date_idx" ON "promo_projects"("organization_id", "launch_date");

CREATE INDEX "promo_projects_owner_id_idx" ON "promo_projects"("owner_id");

CREATE UNIQUE INDEX "promo_projects_promo_id_brand_id_key" ON "promo_projects"("promo_id", "brand_id");

CREATE UNIQUE INDEX "promo_projects_id_organization_id_key" ON "promo_projects"("id", "organization_id");

CREATE UNIQUE INDEX "promo_projects_id_brand_id_key" ON "promo_projects"("id", "brand_id");

CREATE INDEX "promo_project_people_organization_id_user_id_idx" ON "promo_project_people"("organization_id", "user_id");

CREATE UNIQUE INDEX "promo_project_people_project_id_user_id_key" ON "promo_project_people"("project_id", "user_id");

CREATE INDEX "promo_project_activity_organization_id_project_id_created_a_idx" ON "promo_project_activity"("organization_id", "project_id", "created_at");

CREATE INDEX "promo_drafts_organization_id_project_id_idx" ON "promo_drafts"("organization_id", "project_id");

CREATE UNIQUE INDEX "promo_drafts_project_id_version_no_key" ON "promo_drafts"("project_id", "version_no");

CREATE INDEX "copy_ideas_organization_id_owner_id_deleted_at_idx" ON "copy_ideas"("organization_id", "owner_id", "deleted_at");

CREATE UNIQUE INDEX "copy_ideas_id_organization_id_key" ON "copy_ideas"("id", "organization_id");

CREATE INDEX "copy_platforms_organization_id_brand_id_status_idx" ON "copy_platforms"("organization_id", "brand_id", "status");

CREATE INDEX "copy_platforms_project_id_idx" ON "copy_platforms"("project_id");

CREATE INDEX "copy_platforms_idea_id_idx" ON "copy_platforms"("idea_id");

CREATE INDEX "copy_platforms_author_id_idx" ON "copy_platforms"("author_id");

CREATE UNIQUE INDEX "copy_platforms_id_organization_id_key" ON "copy_platforms"("id", "organization_id");

CREATE INDEX "copy_platform_gurus_organization_id_idx" ON "copy_platform_gurus"("organization_id");

CREATE INDEX "calendar_events_promo_project_id_idx" ON "calendar_events"("promo_project_id");

CREATE INDEX "calendar_issues_promo_project_id_idx" ON "calendar_issues"("promo_project_id");

CREATE UNIQUE INDEX "promos_id_brand_id_key" ON "promos"("id", "brand_id");

CREATE UNIQUE INDEX "promos_id_organization_id_key" ON "promos"("id", "organization_id");

CREATE INDEX "research_projects_idea_id_idx" ON "research_projects"("idea_id");

CREATE INDEX "research_projects_promo_project_id_idx" ON "research_projects"("promo_project_id");

ALTER TABLE "promo_projects" ADD CONSTRAINT "promo_projects_promo_id_brand_id_fkey" FOREIGN KEY ("promo_id", "brand_id") REFERENCES "promos"("id", "brand_id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "promo_projects" ADD CONSTRAINT "promo_projects_stage_id_fkey" FOREIGN KEY ("stage_id") REFERENCES "promo_project_stages"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "promo_project_people" ADD CONSTRAINT "promo_project_people_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "promo_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "promo_project_activity" ADD CONSTRAINT "promo_project_activity_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "promo_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "promo_drafts" ADD CONSTRAINT "promo_drafts_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "promo_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "copy_ideas" ADD CONSTRAINT "copy_ideas_publication_id_fkey" FOREIGN KEY ("publication_id") REFERENCES "ispy_publications"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "copy_platforms" ADD CONSTRAINT "copy_platforms_idea_id_fkey" FOREIGN KEY ("idea_id") REFERENCES "copy_ideas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "copy_platforms" ADD CONSTRAINT "copy_platforms_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "promo_projects"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "copy_platforms" ADD CONSTRAINT "copy_platforms_publication_id_fkey" FOREIGN KEY ("publication_id") REFERENCES "ispy_publications"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "copy_platform_gurus" ADD CONSTRAINT "copy_platform_gurus_platform_id_fkey" FOREIGN KEY ("platform_id") REFERENCES "copy_platforms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "copy_platform_gurus" ADD CONSTRAINT "copy_platform_gurus_guru_id_fkey" FOREIGN KEY ("guru_id") REFERENCES "ispy_gurus"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "research_projects" ADD CONSTRAINT "research_projects_idea_id_fkey" FOREIGN KEY ("idea_id") REFERENCES "copy_ideas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "research_projects" ADD CONSTRAINT "research_projects_promo_project_id_fkey" FOREIGN KEY ("promo_project_id") REFERENCES "promo_projects"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- A promo's lifecycle: draft (a promo project's promo before launch) | live | retired.
ALTER TABLE "promos" ADD CONSTRAINT "promos_lifecycle_check" CHECK ("lifecycle" IN ('draft', 'live', 'retired'));

-- A draft promo is seen only by its own organization: visibility 'organization', source 'draft', both ways (a promo
-- that is not a draft can never keep the draft visibility). Launch clears both back to the default (NULL / 'default').
ALTER TABLE "promos" DROP CONSTRAINT IF EXISTS "promos_visibility_check";
ALTER TABLE "promos" ADD CONSTRAINT "promos_visibility_check" CHECK (
  ("visibility" IS NULL AND "visibility_source" = 'default')
  OR ("visibility" IN ('organization', 'all', 'platform') AND "visibility_source" = 'staff')
  OR ("visibility" = 'organization' AND "visibility_source" = 'draft')
);
ALTER TABLE "promos" ADD CONSTRAINT "promos_draft_visibility_check" CHECK (
  ("lifecycle" = 'draft') = ("visibility_source" = 'draft')
);

-- At most one launch stage per organization.
CREATE UNIQUE INDEX "promo_project_stages_one_launch" ON "promo_project_stages"("organization_id") WHERE "is_launch";

-- Value lists.
ALTER TABLE "promo_project_people" ADD CONSTRAINT "promo_project_people_role_check" CHECK ("role" IN ('copywriter', 'editor', 'viewer'));
ALTER TABLE "copy_ideas" ADD CONSTRAINT "copy_ideas_status_check" CHECK ("status" IN ('new', 'exploring', 'parked'));
ALTER TABLE "copy_ideas" ADD CONSTRAINT "copy_ideas_body_length_check" CHECK (char_length("body") <= 2000);
ALTER TABLE "copy_platforms" ADD CONSTRAINT "copy_platforms_status_check" CHECK ("status" IN ('draft', 'sent'));
-- A sent platform has a version number and a send time. (Sending sets its project too; if that promo is ever removed,
-- the platform is kept and only project_id is cleared.)
ALTER TABLE "copy_platforms" ADD CONSTRAINT "copy_platforms_sent_check" CHECK (
  "status" = 'draft' OR ("version_no" IS NOT NULL AND "sent_at" IS NOT NULL)
);
-- One record: a platform with a project reads its title, publication and gurus from the project's promo.
ALTER TABLE "copy_platforms" ADD CONSTRAINT "copy_platforms_project_owns_identity_check" CHECK (
  "project_id" IS NULL OR ("working_title" IS NULL AND "publication_id" IS NULL)
);
CREATE UNIQUE INDEX "copy_platforms_project_version_key" ON "copy_platforms"("project_id", "version_no") WHERE "project_id" IS NOT NULL AND "version_no" IS NOT NULL;

-- Tenant and user foreign keys (same pattern as the calendar tables).
ALTER TABLE "promo_project_stages" ADD CONSTRAINT "promo_project_stages_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "promo_projects" ADD CONSTRAINT "promo_projects_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "promo_projects" ADD CONSTRAINT "promo_projects_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "promo_project_people" ADD CONSTRAINT "promo_project_people_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "copy_ideas" ADD CONSTRAINT "copy_ideas_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "copy_ideas" ADD CONSTRAINT "copy_ideas_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "copy_ideas" ADD CONSTRAINT "copy_ideas_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "copy_platforms" ADD CONSTRAINT "copy_platforms_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "copy_platforms" ADD CONSTRAINT "copy_platforms_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "copy_platforms" ADD CONSTRAINT "copy_platforms_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Same-organization ties (composite keys; foreign keys ignore row-level security, so these stop a row linking another
-- organization's promo, stage, project, idea or platform by id). Child rows follow their parent when it moves.
ALTER TABLE "promo_projects" ADD CONSTRAINT "promo_projects_promo_org_fkey" FOREIGN KEY ("promo_id", "organization_id") REFERENCES "promos"("id", "organization_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "promo_projects" ADD CONSTRAINT "promo_projects_stage_org_fkey" FOREIGN KEY ("stage_id", "organization_id") REFERENCES "promo_project_stages"("id", "organization_id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "promo_project_people" ADD CONSTRAINT "promo_project_people_project_org_fkey" FOREIGN KEY ("project_id", "organization_id") REFERENCES "promo_projects"("id", "organization_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "promo_project_activity" ADD CONSTRAINT "promo_project_activity_project_org_fkey" FOREIGN KEY ("project_id", "organization_id") REFERENCES "promo_projects"("id", "organization_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "promo_drafts" ADD CONSTRAINT "promo_drafts_project_org_fkey" FOREIGN KEY ("project_id", "organization_id") REFERENCES "promo_projects"("id", "organization_id") ON DELETE CASCADE ON UPDATE CASCADE;
-- A platform with a project has the project's organization and brand (a project removed sets only project_id null).
ALTER TABLE "copy_platforms" ADD CONSTRAINT "copy_platforms_project_org_fkey" FOREIGN KEY ("project_id", "organization_id") REFERENCES "promo_projects"("id", "organization_id") ON DELETE SET NULL ("project_id") ON UPDATE CASCADE;
ALTER TABLE "copy_platforms" ADD CONSTRAINT "copy_platforms_project_brand_fkey" FOREIGN KEY ("project_id", "brand_id") REFERENCES "promo_projects"("id", "brand_id") ON DELETE SET NULL ("project_id") ON UPDATE CASCADE;
ALTER TABLE "copy_platforms" ADD CONSTRAINT "copy_platforms_idea_org_fkey" FOREIGN KEY ("idea_id", "organization_id") REFERENCES "copy_ideas"("id", "organization_id") ON DELETE SET NULL ("idea_id") ON UPDATE NO ACTION;
ALTER TABLE "copy_platform_gurus" ADD CONSTRAINT "copy_platform_gurus_platform_org_fkey" FOREIGN KEY ("platform_id", "organization_id") REFERENCES "copy_platforms"("id", "organization_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "research_projects" ADD CONSTRAINT "research_projects_idea_org_fkey" FOREIGN KEY ("idea_id", "organization_id") REFERENCES "copy_ideas"("id", "organization_id") ON DELETE SET NULL ("idea_id") ON UPDATE NO ACTION;
ALTER TABLE "research_projects" ADD CONSTRAINT "research_projects_promo_project_org_fkey" FOREIGN KEY ("promo_project_id", "organization_id") REFERENCES "promo_projects"("id", "organization_id") ON DELETE SET NULL ("promo_project_id") ON UPDATE NO ACTION;
ALTER TABLE "calendar_events" ADD CONSTRAINT "calendar_events_promo_project_org_fkey" FOREIGN KEY ("promo_project_id", "organization_id") REFERENCES "promo_projects"("id", "organization_id") ON DELETE SET NULL ("promo_project_id") ON UPDATE NO ACTION;
ALTER TABLE "calendar_issues" ADD CONSTRAINT "calendar_issues_promo_project_org_fkey" FOREIGN KEY ("promo_project_id", "organization_id") REFERENCES "promo_projects"("id", "organization_id") ON DELETE SET NULL ("promo_project_id") ON UPDATE NO ACTION;

-- Organization tables: tenant row-level security.
DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['promo_project_stages', 'promo_projects', 'promo_project_people', 'promo_project_activity',
                                    'promo_drafts', 'copy_ideas', 'copy_platforms', 'copy_platform_gurus']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', table_name);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (public.bypass_rls() OR organization_id = public.current_org_id()) WITH CHECK (public.bypass_rls() OR organization_id = public.current_org_id())', table_name);
  END LOOP;
END $$;

-- The default promo project stages (MTARIX's promo stages). Gives an organization the defaults only when it has no
-- stages yet, so an organization's own list is never changed. Idempotent; returns the number of stages added.
-- provisionOrganization() calls it for every new organization.
CREATE OR REPLACE FUNCTION public.promo_project_stages_seed(org uuid) RETURNS integer
LANGUAGE plpgsql AS $fn$
DECLARE added integer;
BEGIN
  IF EXISTS (SELECT 1 FROM promo_project_stages WHERE organization_id = org) THEN
    RETURN 0;
  END IF;
  INSERT INTO promo_project_stages (id, organization_id, name, color, sort_order, is_launch, opens_copy, is_closed, auto_analyze, updated_at)
  SELECT gen_random_uuid(), org, s.name, s.color, s.ord, s.launch, s.opens, s.closed, false, CURRENT_TIMESTAMP
  FROM (VALUES
    ('Idea',          '#9ca3af', 0, false, false, false),
    ('Committed',     '#6366f1', 1, false, false, false),
    ('Copy platform', '#0ea5e9', 2, false, false, false),
    ('Writing',       '#14b8a6', 3, false, false, false),
    ('CUB',           '#f59e0b', 4, false, true,  false),
    ('Legal',         '#f97316', 5, false, false, false),
    ('Production',    '#8b5cf6', 6, false, false, false),
    ('Complete',      '#22c55e', 7, true,  false, true),
    ('Tabled',        '#a8a29e', 8, false, false, true),
    ('Cancelled',     '#ef4444', 9, false, false, true)
  ) AS s(name, color, ord, launch, opens, closed)
  ON CONFLICT ("organization_id", "name") DO NOTHING;
  GET DIAGNOSTICS added = ROW_COUNT;
  RETURN added;
END
$fn$;

-- Stages for every existing organization, and the new permission editorial.drafts.view_all (View promo drafts) for
-- the Admin role template and every organization's Admin role (Owner gets every permission at boot; new templates
-- get it from the manifest). One DO block for bypass_rls.
DO $$
DECLARE org record;
BEGIN
  PERFORM set_config('app.bypass_rls', 'on', true);
  FOR org IN SELECT id FROM organizations LOOP
    PERFORM public.promo_project_stages_seed(org.id);
  END LOOP;

  INSERT INTO platform_role_template_grants (template_id, permission)
  SELECT id, 'editorial.drafts.view_all' FROM platform_role_templates WHERE slug = 'admin'
  ON CONFLICT DO NOTHING;

  INSERT INTO role_permissions (id, organization_id, role_id, permission, effect)
  SELECT gen_random_uuid(), organization_id, id, 'editorial.drafts.view_all', 'ALLOW'
  FROM roles WHERE slug = 'admin'
  ON CONFLICT (role_id, permission) DO NOTHING;
END $$;
