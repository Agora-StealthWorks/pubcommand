SET lock_timeout = '5s';

-- Live Rooms → Room address: a brand's own room domain while it is set up on the Webinar Rooms
-- Railway service (one per brand). The address rooms are served on lives in Webinar Rooms; this row
-- holds the Railway registration, the DNS records to add and the last check.
CREATE TABLE "rooms_brand_domains" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "hostname" TEXT NOT NULL,
    "railway_domain_id" TEXT,
    "dns_records" JSONB NOT NULL DEFAULT '[]',
    "status" "CustomDomainStatus" NOT NULL DEFAULT 'PENDING_DNS',
    "error" TEXT,
    "last_checked_at" TIMESTAMP(3),
    "verified_at" TIMESTAMP(3),
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "rooms_brand_domains_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "rooms_brand_domains_brand_id_key" ON "rooms_brand_domains"("brand_id");
CREATE UNIQUE INDEX "rooms_brand_domains_hostname_key" ON "rooms_brand_domains"("hostname");
CREATE INDEX "rooms_brand_domains_organization_id_idx" ON "rooms_brand_domains"("organization_id");

ALTER TABLE "rooms_brand_domains" ADD CONSTRAINT "rooms_brand_domains_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "rooms_brand_domains" ADD CONSTRAINT "rooms_brand_domains_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Row-level security: tenant isolation.
ALTER TABLE "rooms_brand_domains" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "rooms_brand_domains" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "rooms_brand_domains";
CREATE POLICY tenant_isolation ON "rooms_brand_domains" USING (public.bypass_rls() OR organization_id = public.current_org_id()) WITH CHECK (public.bypass_rls() OR organization_id = public.current_org_id());
