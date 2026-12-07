-- Retail pricing for support agents: another retail price, the order form link, and whether prices are confirmed.
ALTER TABLE "calendar_publications" ADD COLUMN "other_retail_price" TEXT;
ALTER TABLE "calendar_publications" ADD COLUMN "order_form_url" TEXT;
ALTER TABLE "calendar_publications" ADD COLUMN "price_status" TEXT NOT NULL DEFAULT 'draft';
