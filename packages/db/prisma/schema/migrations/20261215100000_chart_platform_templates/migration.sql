-- ChartBuilder app-wide templates, owned by the platform and edited in Console → ChartBuilder templates.
-- Every organization gets a linked copy in chart_templates (platform_template_id); the console rewrites the
-- copies when it changes the template. Rows are seeded by the app on boot from the shared code starters
-- (create-only by slug), so this migration only adds the table and the link. No data is rewritten here.
CREATE TABLE IF NOT EXISTS "chart_platform_templates" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "slug" TEXT,
  "name" TEXT NOT NULL,
  "description" TEXT NOT NULL DEFAULT '',
  "category" TEXT NOT NULL DEFAULT 'PROMO',
  "style" JSONB NOT NULL,
  "sort_order" INTEGER NOT NULL DEFAULT 100,
  "created_by_id" UUID,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "chart_platform_templates_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "chart_platform_templates_slug_key" ON "chart_platform_templates"("slug");

-- Platform table: only code that sets app.bypass_rls (platformTx) may read or write.
ALTER TABLE "chart_platform_templates" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "chart_platform_templates" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_only ON "chart_platform_templates";
CREATE POLICY platform_only ON "chart_platform_templates" USING (public.bypass_rls()) WITH CHECK (public.bypass_rls());

-- An organization's copy of an app-wide template. Adding a nullable column is instant (no table rewrite).
ALTER TABLE "chart_templates" ADD COLUMN IF NOT EXISTS "platform_template_id" UUID;
CREATE UNIQUE INDEX IF NOT EXISTS "chart_templates_organization_id_platform_template_id_key" ON "chart_templates"("organization_id", "platform_template_id");
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chart_templates_platform_template_id_fkey') THEN
    ALTER TABLE "chart_templates" ADD CONSTRAINT "chart_templates_platform_template_id_fkey"
      FOREIGN KEY ("platform_template_id") REFERENCES "chart_platform_templates"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
