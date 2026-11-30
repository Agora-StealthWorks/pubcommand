-- The organization's own logo and color (separate from its brands'), for Home cards and sign-in.
CREATE TABLE "organization_branding" (
    "organization_id" UUID NOT NULL,
    "logo_filename" TEXT,
    "logo_mime" TEXT,
    "logo_data" BYTEA,
    "logo_on_dark_filename" TEXT,
    "logo_on_dark_mime" TEXT,
    "logo_on_dark_data" BYTEA,
    "primary_color" TEXT,
    "updated_by_id" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "organization_branding_pkey" PRIMARY KEY ("organization_id")
);

ALTER TABLE "organization_branding" ADD CONSTRAINT "organization_branding_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "organization_branding" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "organization_branding" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "organization_branding";
CREATE POLICY tenant_isolation ON "organization_branding"
  USING (public.bypass_rls() OR organization_id = public.current_org_id())
  WITH CHECK (public.bypass_rls() OR organization_id = public.current_org_id());
