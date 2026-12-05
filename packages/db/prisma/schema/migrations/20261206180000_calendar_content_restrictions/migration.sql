-- Content restrictions and the Promo Launch item type.
--  * calendar_content_restrictions: each brand's editable list (Settings → Calendar → Content restrictions). Every
--    existing brand starts with "Unlimited" and "Pro" (a brand made later gets them the first time its list is read).
--    Removing one is a soft delete (deleted_at), so items keep it.
--  * calendar_issue_restrictions: the restrictions a calendar item has, by id (several per item).
--  * calendar_issues.issue_type also allows 'promo_launch' (an item type only: it has no publishing schedule).

CREATE TABLE "calendar_content_restrictions" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "calendar_content_restrictions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "calendar_issue_restrictions" (
    "issue_id" UUID NOT NULL,
    "restriction_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "calendar_issue_restrictions_pkey" PRIMARY KEY ("issue_id", "restriction_id")
);

CREATE UNIQUE INDEX "calendar_content_restrictions_brand_id_name_key" ON "calendar_content_restrictions"("brand_id", "name");
CREATE UNIQUE INDEX "calendar_content_restrictions_id_organization_id_key" ON "calendar_content_restrictions"("id", "organization_id");
CREATE INDEX "calendar_content_restrictions_organization_id_brand_id_idx" ON "calendar_content_restrictions"("organization_id", "brand_id");
CREATE INDEX "calendar_issue_restrictions_organization_id_idx" ON "calendar_issue_restrictions"("organization_id");
CREATE INDEX "calendar_issue_restrictions_restriction_id_idx" ON "calendar_issue_restrictions"("restriction_id");
CREATE UNIQUE INDEX "calendar_issues_id_organization_id_key" ON "calendar_issues"("id", "organization_id");

ALTER TABLE "calendar_content_restrictions" ADD CONSTRAINT "calendar_content_restrictions_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "calendar_content_restrictions" ADD CONSTRAINT "calendar_content_restrictions_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "calendar_issue_restrictions" ADD CONSTRAINT "calendar_issue_restrictions_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- Same-organization ties (foreign keys ignore row-level security): a link row has its item's and its restriction's organization.
ALTER TABLE "calendar_issue_restrictions" ADD CONSTRAINT "calendar_issue_restrictions_issue_org_fkey" FOREIGN KEY ("issue_id", "organization_id") REFERENCES "calendar_issues"("id", "organization_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "calendar_issue_restrictions" ADD CONSTRAINT "calendar_issue_restrictions_restriction_org_fkey" FOREIGN KEY ("restriction_id", "organization_id") REFERENCES "calendar_content_restrictions"("id", "organization_id") ON DELETE CASCADE ON UPDATE CASCADE;

DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['calendar_content_restrictions', 'calendar_issue_restrictions']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', table_name);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (public.bypass_rls() OR organization_id = public.current_org_id()) WITH CHECK (public.bypass_rls() OR organization_id = public.current_org_id())', table_name);
  END LOOP;
END $$;

-- Every existing brand starts with Unlimited and Pro.
INSERT INTO "calendar_content_restrictions" ("id", "organization_id", "brand_id", "name", "sort_order", "created_at", "updated_at")
SELECT gen_random_uuid(), b."organization_id", b."id", d.name, d.sort_order, now(), now()
FROM "brands" b
CROSS JOIN (VALUES ('Unlimited', 0), ('Pro', 1)) AS d(name, sort_order)
ON CONFLICT ("brand_id", "name") DO NOTHING;

-- Promo Launch joins the item types.
ALTER TABLE "calendar_issues" DROP CONSTRAINT IF EXISTS "calendar_issues_issue_type_check";
ALTER TABLE "calendar_issues" ADD CONSTRAINT "calendar_issues_issue_type_check" CHECK ("issue_type" IN ('issue', 'update', 'livestream', 'promo_launch'));
