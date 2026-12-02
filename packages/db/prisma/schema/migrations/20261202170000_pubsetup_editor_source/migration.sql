-- Where a Publication Setup editor came from: NULL = made by staff; 'publications_registry' = made from a registry guru
-- by the setup-editors sync (apps/web/src/features/ispy/setup-editors.ts). Brand websites leave registry-made editors
-- out until staff write a short bio. Additive only: a nullable column; pubsetup_editors keeps its row-level security.
ALTER TABLE "pubsetup_editors" ADD COLUMN "source" TEXT;

-- Editors the sync already made (audited as pubsetup.editor.created via publications_registry).
DO $$
BEGIN
  PERFORM set_config('app.bypass_rls', 'on', true);
  UPDATE "pubsetup_editors" e SET "source" = 'publications_registry'
  WHERE e."source" IS NULL AND e."id"::text IN (
    SELECT a."target_id" FROM "audit_logs" a
    WHERE a."action" = 'pubsetup.editor.created' AND a."metadata"->>'via' = 'publications_registry' AND a."target_id" IS NOT NULL
  );
END $$;
