-- Restore the admin console workspace's slug (approved by Stephen, 2026-11-30; backup taken first).
-- On 2026-11-30 the console organization's slug was changed, moving "pubcommand-console" into
-- organization_slug_history. The app finds the console workspace by that slug, so the console's AI
-- agents, BrainChat data and console apps broke. This puts the slug back.
-- Guarded: it changes nothing unless no organization holds the slug and the history row exists.
SELECT set_config('app.bypass_rls', 'on', true);

CREATE TEMP TABLE "_console_slug_restore" ON COMMIT DROP AS
  SELECT h."organization_id"
  FROM "organization_slug_history" AS h
  WHERE h."slug" = 'pubcommand-console'
    AND NOT EXISTS (SELECT 1 FROM "organizations" AS o WHERE o."slug" = 'pubcommand-console');

-- The history row must go first: the slug trigger refuses a slug that is still in history.
DELETE FROM "organization_slug_history"
WHERE "slug" = 'pubcommand-console'
  AND "organization_id" IN (SELECT "organization_id" FROM "_console_slug_restore");

UPDATE "organizations"
SET "slug" = 'pubcommand-console', "updated_at" = CURRENT_TIMESTAMP
WHERE "id" IN (SELECT "organization_id" FROM "_console_slug_restore");
