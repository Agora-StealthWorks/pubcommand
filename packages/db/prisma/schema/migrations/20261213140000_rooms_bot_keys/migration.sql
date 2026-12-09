SET lock_timeout = '5s';

-- Live Rooms → Bots → "Use with AI agents": one stored Webinar Rooms bot key per brand, encrypted
-- with AUTH_SECRET (AES-256-GCM). The MCP tools list_room_bot_channels, read_room_chat and
-- post_room_message call Webinar Rooms with it. Only the last four characters are kept in the clear.
CREATE TABLE "rooms_bot_keys" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "bot_id" TEXT NOT NULL,
    "key_enc" TEXT NOT NULL,
    "key_hint" TEXT NOT NULL,
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "rooms_bot_keys_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "rooms_bot_keys_brand_id_key" ON "rooms_bot_keys"("brand_id");
CREATE INDEX "rooms_bot_keys_organization_id_idx" ON "rooms_bot_keys"("organization_id");

ALTER TABLE "rooms_bot_keys" ADD CONSTRAINT "rooms_bot_keys_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "rooms_bot_keys" ADD CONSTRAINT "rooms_bot_keys_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Row-level security: tenant isolation.
ALTER TABLE "rooms_bot_keys" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "rooms_bot_keys" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "rooms_bot_keys";
CREATE POLICY tenant_isolation ON "rooms_bot_keys" USING (public.bypass_rls() OR organization_id = public.current_org_id()) WITH CHECK (public.bypass_rls() OR organization_id = public.current_org_id());
