-- Calendar sync: private subscribe (ICS) links and direct sync to a Microsoft 365 or Google calendar.
-- Feed tokens are stored as SHA-256 hashes only; OAuth tokens are encrypted with AUTH_SECRET (never plain).

CREATE TABLE "calendar_feed_tokens" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "brand_id" UUID,
    "token_hash" TEXT NOT NULL,
    "prefix" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_used_at" TIMESTAMP(3),
    "revoked_at" TIMESTAMP(3),
    "revoked_by_id" UUID,
    CONSTRAINT "calendar_feed_tokens_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "calendar_sync_connections" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "account_email" TEXT NOT NULL,
    "calendar_id" TEXT,
    "calendar_name" TEXT,
    "all_brands" BOOLEAN NOT NULL DEFAULT false,
    "brand_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "refresh_token_enc" TEXT NOT NULL,
    "access_token_enc" TEXT,
    "token_expires_at" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'choose_calendar',
    "sync_requested_at" TIMESTAMP(3),
    "sync_started_at" TIMESTAMP(3),
    "last_synced_at" TIMESTAMP(3),
    "last_error" TEXT,
    "last_counts" JSONB,
    "retry_after" TIMESTAMP(3),
    "failure_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "calendar_sync_connections_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "calendar_sync_connections_provider_check" CHECK ("provider" IN ('microsoft', 'google')),
    CONSTRAINT "calendar_sync_connections_status_check" CHECK ("status" IN ('choose_calendar', 'active', 'paused', 'needs_reconnect'))
);

CREATE TABLE "calendar_sync_items" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "connection_id" UUID NOT NULL,
    "item_key" TEXT NOT NULL,
    "remote_id" TEXT NOT NULL,
    "content_hash" TEXT NOT NULL,
    "ends_on" DATE NOT NULL,
    "synced_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "calendar_sync_items_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "calendar_feed_tokens_token_hash_key" ON "calendar_feed_tokens"("token_hash");
CREATE INDEX "calendar_feed_tokens_organization_id_user_id_revoked_at_idx" ON "calendar_feed_tokens"("organization_id", "user_id", "revoked_at");
CREATE INDEX "calendar_sync_connections_organization_id_user_id_idx" ON "calendar_sync_connections"("organization_id", "user_id");
CREATE INDEX "calendar_sync_connections_status_last_synced_at_idx" ON "calendar_sync_connections"("status", "last_synced_at");
CREATE UNIQUE INDEX "calendar_sync_items_connection_id_item_key_key" ON "calendar_sync_items"("connection_id", "item_key");
CREATE INDEX "calendar_sync_items_organization_id_idx" ON "calendar_sync_items"("organization_id");

ALTER TABLE "calendar_feed_tokens" ADD CONSTRAINT "calendar_feed_tokens_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "calendar_feed_tokens" ADD CONSTRAINT "calendar_feed_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "calendar_feed_tokens" ADD CONSTRAINT "calendar_feed_tokens_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "calendar_sync_connections" ADD CONSTRAINT "calendar_sync_connections_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "calendar_sync_connections" ADD CONSTRAINT "calendar_sync_connections_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "calendar_sync_items" ADD CONSTRAINT "calendar_sync_items_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "calendar_sync_items" ADD CONSTRAINT "calendar_sync_items_connection_id_fkey" FOREIGN KEY ("connection_id") REFERENCES "calendar_sync_connections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Row-level security: tenant isolation.
DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['calendar_feed_tokens', 'calendar_sync_connections', 'calendar_sync_items']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', table_name);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (public.bypass_rls() OR organization_id = public.current_org_id()) WITH CHECK (public.bypass_rls() OR organization_id = public.current_org_id())', table_name);
  END LOOP;
END $$;
