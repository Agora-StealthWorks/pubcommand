-- Email log (Admin → Emails → Sent log, Settings → Email → Sent emails). Additive: two new tables.
CREATE TABLE "email_messages" (
    "id" UUID NOT NULL,
    "organization_id" UUID,
    "kind" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "from_header" TEXT NOT NULL,
    "recipients" TEXT[],
    "resend_id" TEXT,
    "via_org_key" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL,
    "error" TEXT,
    "delivered_at" TIMESTAMP(3),
    "bounced_at" TIMESTAMP(3),
    "complained_at" TIMESTAMP(3),
    "open_count" INTEGER NOT NULL DEFAULT 0,
    "first_opened_at" TIMESTAMP(3),
    "last_opened_at" TIMESTAMP(3),
    "click_count" INTEGER NOT NULL DEFAULT 0,
    "last_clicked_at" TIMESTAMP(3),
    "last_clicked_url" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "email_messages_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "email_message_events" (
    "id" UUID NOT NULL,
    "message_id" UUID NOT NULL,
    "organization_id" UUID,
    "event_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "url" TEXT,
    "occurred_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "email_message_events_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "email_messages_resend_id_key" ON "email_messages"("resend_id");
CREATE INDEX "email_messages_organization_id_created_at_idx" ON "email_messages"("organization_id", "created_at");
CREATE INDEX "email_messages_created_at_idx" ON "email_messages"("created_at");
CREATE UNIQUE INDEX "email_message_events_event_id_key" ON "email_message_events"("event_id");
CREATE INDEX "email_message_events_message_id_occurred_at_idx" ON "email_message_events"("message_id", "occurred_at");
CREATE INDEX "email_message_events_organization_id_idx" ON "email_message_events"("organization_id");

ALTER TABLE "email_messages" ADD CONSTRAINT "email_messages_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "email_message_events" ADD CONSTRAINT "email_message_events_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "email_message_events" ADD CONSTRAINT "email_message_events_message_id_fkey" FOREIGN KEY ("message_id") REFERENCES "email_messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Tenant isolation. PubCommand's own emails (organization_id NULL) match no organization, so only
-- bypass_rls transactions (the console, the Resend webhook) can read them.
DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['email_messages', 'email_message_events']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', table_name);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (public.bypass_rls() OR organization_id = public.current_org_id()) WITH CHECK (public.bypass_rls() OR organization_id = public.current_org_id())', table_name);
  END LOOP;
END $$;
