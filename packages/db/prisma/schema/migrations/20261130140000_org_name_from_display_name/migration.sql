-- Organization Settings → Display name only updated org_settings, while menus, the switcher, the
-- console and the home cards read organizations.name. The app now saves both; this brings existing
-- renames across (the display name is what the organization's admins last chose).
SELECT set_config('app.bypass_rls', 'on', true);
UPDATE "organizations" AS o
SET "name" = left(btrim(s."display_name"), 120), "updated_at" = CURRENT_TIMESTAMP
FROM "org_settings" AS s
WHERE s."organization_id" = o."id"
  AND btrim(s."display_name") <> ''
  AND btrim(s."display_name") <> o."name";
