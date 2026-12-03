-- Reporting → Mailings: Agora's per-send email results (the "Agora Mailing Data" sheet), one send with its offer
-- lines, linked to the Publications registry and matched to iSpy emails. Platform tables (platform_only RLS).

-- CreateTable
CREATE TABLE "mailing_sends" (
    "id" UUID NOT NULL,
    "mail_date" DATE NOT NULL,
    "subject" TEXT NOT NULL,
    "subject_key" TEXT NOT NULL,
    "elist_raw" TEXT NOT NULL,
    "list_code" TEXT NOT NULL,
    "campaign_type" TEXT NOT NULL DEFAULT '',
    "list_type" TEXT NOT NULL DEFAULT '',
    "affiliate_raw" TEXT NOT NULL DEFAULT '',
    "mailed" INTEGER NOT NULL DEFAULT 0,
    "opens" INTEGER NOT NULL DEFAULT 0,
    "clicks" INTEGER NOT NULL DEFAULT 0,
    "open_rate" DOUBLE PRECISION,
    "click_rate" DOUBLE PRECISION,
    "click_to_open" DOUBLE PRECISION,
    "revenue_cents" BIGINT NOT NULL DEFAULT 0,
    "publisher_id" UUID,
    "list_id" UUID,
    "publication_id" UUID,
    "link_status" TEXT NOT NULL DEFAULT 'unmatched',
    "capture_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "mailing_sends_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mailing_offers" (
    "id" UUID NOT NULL,
    "send_id" UUID NOT NULL,
    "offer_raw" TEXT NOT NULL,
    "offer_code" TEXT NOT NULL,
    "code_key" TEXT NOT NULL,
    "item_affiliate_raw" TEXT NOT NULL DEFAULT '',
    "item_publisher_id" UUID,
    "revenue_cents" BIGINT NOT NULL DEFAULT 0,
    "link_clicks" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "mailing_offers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mailing_ispy_matches" (
    "id" UUID NOT NULL,
    "send_id" UUID NOT NULL,
    "ispy_email_id" UUID NOT NULL,
    "method" TEXT NOT NULL,
    "score" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'auto',
    "reviewed_by_id" UUID,
    "reviewed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mailing_ispy_matches_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "mailing_sends_mail_date_idx" ON "mailing_sends"("mail_date");

-- CreateIndex
CREATE INDEX "mailing_sends_list_id_mail_date_idx" ON "mailing_sends"("list_id", "mail_date");

-- CreateIndex
CREATE INDEX "mailing_sends_publication_id_mail_date_idx" ON "mailing_sends"("publication_id", "mail_date");

-- CreateIndex
CREATE INDEX "mailing_sends_publisher_id_mail_date_idx" ON "mailing_sends"("publisher_id", "mail_date");

-- CreateIndex
CREATE INDEX "mailing_sends_list_code_idx" ON "mailing_sends"("list_code");

-- CreateIndex
CREATE UNIQUE INDEX "mailing_sends_mail_date_list_code_subject_key_mailed_key" ON "mailing_sends"("mail_date", "list_code", "subject_key", "mailed");

-- CreateIndex
CREATE INDEX "mailing_offers_code_key_idx" ON "mailing_offers"("code_key");

-- CreateIndex
CREATE INDEX "mailing_offers_item_publisher_id_idx" ON "mailing_offers"("item_publisher_id");

-- CreateIndex
CREATE UNIQUE INDEX "mailing_offers_send_id_code_key_key" ON "mailing_offers"("send_id", "code_key");

-- CreateIndex
CREATE INDEX "mailing_ispy_matches_ispy_email_id_idx" ON "mailing_ispy_matches"("ispy_email_id");

-- CreateIndex
CREATE INDEX "mailing_ispy_matches_status_idx" ON "mailing_ispy_matches"("status");

-- CreateIndex
CREATE UNIQUE INDEX "mailing_ispy_matches_send_id_ispy_email_id_key" ON "mailing_ispy_matches"("send_id", "ispy_email_id");

-- AddForeignKey
ALTER TABLE "mailing_sends" ADD CONSTRAINT "mailing_sends_publisher_id_fkey" FOREIGN KEY ("publisher_id") REFERENCES "ispy_publishers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mailing_sends" ADD CONSTRAINT "mailing_sends_list_id_fkey" FOREIGN KEY ("list_id") REFERENCES "ispy_lists"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mailing_sends" ADD CONSTRAINT "mailing_sends_publication_id_fkey" FOREIGN KEY ("publication_id") REFERENCES "ispy_publications"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mailing_sends" ADD CONSTRAINT "mailing_sends_capture_id_fkey" FOREIGN KEY ("capture_id") REFERENCES "sales_captures"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mailing_offers" ADD CONSTRAINT "mailing_offers_send_id_fkey" FOREIGN KEY ("send_id") REFERENCES "mailing_sends"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mailing_offers" ADD CONSTRAINT "mailing_offers_item_publisher_id_fkey" FOREIGN KEY ("item_publisher_id") REFERENCES "ispy_publishers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mailing_ispy_matches" ADD CONSTRAINT "mailing_ispy_matches_send_id_fkey" FOREIGN KEY ("send_id") REFERENCES "mailing_sends"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mailing_ispy_matches" ADD CONSTRAINT "mailing_ispy_matches_ispy_email_id_fkey" FOREIGN KEY ("ispy_email_id") REFERENCES "ispy_emails"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- The Mailings sheet. Read each morning at 6:15 AM Eastern; super admins can change the link on Reporting → Sources.
INSERT INTO "report_sources" ("id", "label", "spreadsheet_id", "updated_at") VALUES
  ('mailings', 'Agora mailing data (daily)', '1kBV3WAUYb46yBjw2m-3DFMYmSm21-EvRu2-Sp7OWg5w', CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;

DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['mailing_sends', 'mailing_offers', 'mailing_ispy_matches']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format('DROP POLICY IF EXISTS platform_only ON %I', table_name);
    EXECUTE format('CREATE POLICY platform_only ON %I USING (public.bypass_rls()) WITH CHECK (public.bypass_rls())', table_name);
  END LOOP;
END $$;
