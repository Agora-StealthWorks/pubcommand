-- Platform roles (templates every organization's roles follow, app by app, unless the organization
-- customized that app) and user groups (platform-wide and per organization) that add app access on
-- top of a member's role. All additive: existing roles are linked to the built-in templates on boot
-- (packages/db/src/role-templates.ts), and apps where they differ are marked customized, so nobody's
-- access changes.

-- CreateEnum
CREATE TYPE "GroupAppLevel" AS ENUM ('VIEW', 'EDIT', 'MANAGE');

-- AlterTable
ALTER TABLE "roles" ADD COLUMN     "template_id" UUID;

-- CreateTable
CREATE TABLE "platform_role_templates" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "is_system" BOOLEAN NOT NULL DEFAULT false,
    "known_modules" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

CONSTRAINT "platform_role_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_role_template_grants" (
    "template_id" UUID NOT NULL,
    "permission" TEXT NOT NULL,

CONSTRAINT "platform_role_template_grants_pkey" PRIMARY KEY ("template_id","permission")
);

-- CreateTable
CREATE TABLE "role_app_overrides" (
    "organization_id" UUID NOT NULL,
    "role_id" UUID NOT NULL,
    "module_id" TEXT NOT NULL,
    "updated_by_id" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

CONSTRAINT "role_app_overrides_pkey" PRIMARY KEY ("role_id","module_id")
);

-- CreateTable
CREATE TABLE "platform_user_groups" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

CONSTRAINT "platform_user_groups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_user_group_members" (
    "group_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "added_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

CONSTRAINT "platform_user_group_members_pkey" PRIMARY KEY ("group_id","user_id")
);

-- CreateTable
CREATE TABLE "platform_user_group_apps" (
    "group_id" UUID NOT NULL,
    "module_id" TEXT NOT NULL,
    "level" "GroupAppLevel" NOT NULL,

CONSTRAINT "platform_user_group_apps_pkey" PRIMARY KEY ("group_id","module_id")
);

-- CreateTable
CREATE TABLE "user_groups" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

CONSTRAINT "user_groups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_group_members" (
    "organization_id" UUID NOT NULL,
    "group_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "added_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

CONSTRAINT "user_group_members_pkey" PRIMARY KEY ("group_id","user_id")
);

-- CreateTable
CREATE TABLE "user_group_apps" (
    "organization_id" UUID NOT NULL,
    "group_id" UUID NOT NULL,
    "module_id" TEXT NOT NULL,
    "level" "GroupAppLevel" NOT NULL,

CONSTRAINT "user_group_apps_pkey" PRIMARY KEY ("group_id","module_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "platform_role_templates_slug_key" ON "platform_role_templates"("slug");

-- CreateIndex
CREATE INDEX "role_app_overrides_organization_id_idx" ON "role_app_overrides"("organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "platform_user_groups_slug_key" ON "platform_user_groups"("slug");

-- CreateIndex
CREATE INDEX "platform_user_group_members_user_id_idx" ON "platform_user_group_members"("user_id");

-- CreateIndex
CREATE INDEX "user_groups_organization_id_idx" ON "user_groups"("organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "user_groups_organization_id_slug_key" ON "user_groups"("organization_id", "slug");

-- CreateIndex
CREATE INDEX "user_group_members_organization_id_user_id_idx" ON "user_group_members"("organization_id", "user_id");

-- CreateIndex
CREATE INDEX "user_group_apps_organization_id_idx" ON "user_group_apps"("organization_id");

-- AddForeignKey
ALTER TABLE "platform_role_template_grants" ADD CONSTRAINT "platform_role_template_grants_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "platform_role_templates"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_app_overrides" ADD CONSTRAINT "role_app_overrides_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_user_group_members" ADD CONSTRAINT "platform_user_group_members_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "platform_user_groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_user_group_apps" ADD CONSTRAINT "platform_user_group_apps_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "platform_user_groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_group_members" ADD CONSTRAINT "user_group_members_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "user_groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_group_apps" ADD CONSTRAINT "user_group_apps_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "user_groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roles" ADD CONSTRAINT "roles_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "platform_role_templates"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Platform tables: no organization_id, so the tenant client cannot reach them. Only platform code
-- (a transaction that sets app.bypass_rls) reads or writes them.
DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['platform_role_templates', 'platform_role_template_grants', 'platform_user_groups', 'platform_user_group_members', 'platform_user_group_apps']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format('DROP POLICY IF EXISTS platform_only ON %I', table_name);
    EXECUTE format('CREATE POLICY platform_only ON %I USING (public.bypass_rls()) WITH CHECK (public.bypass_rls())', table_name);
  END LOOP;
END $$;

-- Tenant tables: an organization sees and writes only its own rows.
DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['role_app_overrides', 'user_groups', 'user_group_members', 'user_group_apps']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', table_name);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (public.bypass_rls() OR organization_id = public.current_org_id()) WITH CHECK (public.bypass_rls() OR organization_id = public.current_org_id())', table_name);
  END LOOP;
END $$;

-- Tenant rows go with their organization, and group memberships with their person
-- (the same pattern as older tenant tables; these keys are not modelled in Prisma).
ALTER TABLE "user_groups" ADD CONSTRAINT "user_groups_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "role_app_overrides" ADD CONSTRAINT "role_app_overrides_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "user_group_members" ADD CONSTRAINT "user_group_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "platform_user_group_members" ADD CONSTRAINT "platform_user_group_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
