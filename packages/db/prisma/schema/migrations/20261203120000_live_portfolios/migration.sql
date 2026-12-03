-- Portfolio Manager: Private and Live portfolios. A Live portfolio follows a publication's Track Record source
-- (track_record_services); its positions mirror the source trades and remember which trade they came from.
-- Additive only: new nullable columns and columns with defaults, two indexes, one FK.
ALTER TABLE "track_portfolios" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'PRIVATE';
ALTER TABLE "track_portfolios" ADD COLUMN "service_id" UUID;
ALTER TABLE "track_portfolios" ADD COLUMN "source_portfolio" TEXT;
ALTER TABLE "track_portfolios" ADD COLUMN "last_sync_at" TIMESTAMP(3);
ALTER TABLE "track_portfolios" ADD COLUMN "last_sync_message" TEXT;
CREATE INDEX "track_portfolios_service_id_idx" ON "track_portfolios"("service_id");
ALTER TABLE "track_portfolios" ADD CONSTRAINT "track_portfolios_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "track_record_services"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "track_positions" ADD COLUMN "source_key" TEXT;
ALTER TABLE "track_positions" ADD COLUMN "edited_at" TIMESTAMP(3);
CREATE INDEX "track_positions_portfolio_id_source_key_idx" ON "track_positions"("portfolio_id", "source_key");
-- Two syncs of one Live portfolio at once (hourly job + "Sync now") must not copy a trade twice. SQL only, like FKs.
CREATE UNIQUE INDEX "track_positions_portfolio_source_key_live_uq" ON "track_positions"("portfolio_id", "source_key") WHERE "source_key" IS NOT NULL AND "deleted_at" IS NULL;

-- Platform-wide switch for sending Live portfolio edits back to Airtable / Google Sheets. Off.
ALTER TABLE "track_record_connection" ADD COLUMN "write_back_enabled" BOOLEAN NOT NULL DEFAULT false;

-- New permission performance.positions.edit (close, update and add positions): on for everyone who can see Track
-- Record. Existing role templates, organization roles and exclusions that have performance.read get it too (new
-- templates get it from the manifest; Owner already has every permission). One DO block for bypass_rls.
DO $$
BEGIN
  PERFORM set_config('app.bypass_rls', 'on', true);

  INSERT INTO platform_role_template_grants (template_id, permission)
  SELECT template_id, 'performance.positions.edit' FROM platform_role_template_grants WHERE permission = 'performance.read'
  ON CONFLICT DO NOTHING;

  INSERT INTO role_permissions (id, organization_id, role_id, permission, effect)
  SELECT gen_random_uuid(), organization_id, role_id, 'performance.positions.edit', effect
  FROM role_permissions WHERE permission = 'performance.read'
  ON CONFLICT (role_id, permission) DO NOTHING;

  INSERT INTO exclusions (id, organization_id, permission, user_id, role_id, brand_id, workspace_id, reason, created_at)
  SELECT gen_random_uuid(), organization_id, 'performance.positions.edit', user_id, role_id, brand_id, workspace_id, reason, CURRENT_TIMESTAMP
  FROM exclusions WHERE permission = 'performance.read';
END $$;
