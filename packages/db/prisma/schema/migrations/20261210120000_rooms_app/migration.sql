-- Rooms (module "rooms", modules/rooms): the admin for Webinar Rooms, the standalone live-room app. No new
-- tables: rooms, streams and themes live in that app and link back to PubCommand by brand and publication id.
-- Everyone who has Websites gets Rooms (members sign in to rooms with their website account): the same plans,
-- switches, per-member app access, role grants, exclusions, groups and default apps are copied from "websites".
-- websites.read → rooms.read, websites.write → rooms.write, websites.publish → rooms.live,
-- websites.settings → rooms.manage.
DO $$
BEGIN
  PERFORM set_config('app.bypass_rls', 'on', true);

  INSERT INTO plan_modules (plan_id, module_id)
  SELECT plan_id, 'rooms' FROM plan_modules WHERE module_id = 'websites'
  ON CONFLICT DO NOTHING;

  INSERT INTO organization_modules (organization_id, module_id, enabled)
  SELECT organization_id, 'rooms', enabled FROM organization_modules WHERE module_id = 'websites'
  ON CONFLICT DO NOTHING;

  INSERT INTO organization_app_access (organization_id, module_id, access, updated_by_id, updated_at)
  SELECT organization_id, 'rooms', access, updated_by_id, CURRENT_TIMESTAMP FROM organization_app_access WHERE module_id = 'websites'
  ON CONFLICT DO NOTHING;

  INSERT INTO member_app_access (organization_id, user_id, module_id, level, updated_by_id, updated_at)
  SELECT organization_id, user_id, 'rooms', level, updated_by_id, CURRENT_TIMESTAMP FROM member_app_access WHERE module_id = 'websites'
  ON CONFLICT DO NOTHING;

  INSERT INTO role_permissions (id, organization_id, role_id, permission, effect)
  SELECT gen_random_uuid(), organization_id, role_id,
    CASE permission WHEN 'websites.read' THEN 'rooms.read' WHEN 'websites.write' THEN 'rooms.write' WHEN 'websites.publish' THEN 'rooms.live' ELSE 'rooms.manage' END, effect
  FROM role_permissions WHERE permission IN ('websites.read', 'websites.write', 'websites.publish', 'websites.settings')
  ON CONFLICT (role_id, permission) DO NOTHING;

  INSERT INTO exclusions (id, organization_id, permission, user_id, role_id, brand_id, workspace_id, reason, created_at)
  SELECT gen_random_uuid(), organization_id,
    CASE permission WHEN 'websites.read' THEN 'rooms.read' WHEN 'websites.write' THEN 'rooms.write' WHEN 'websites.publish' THEN 'rooms.live' ELSE 'rooms.manage' END,
    user_id, role_id, brand_id, workspace_id, reason, CURRENT_TIMESTAMP
  FROM exclusions WHERE permission IN ('websites.read', 'websites.write', 'websites.publish', 'websites.settings');

  -- Platform role templates: the same copy, so the boot sync does not take the role grants above away again.
  INSERT INTO platform_role_template_grants (template_id, permission)
  SELECT template_id,
    CASE permission WHEN 'websites.read' THEN 'rooms.read' WHEN 'websites.write' THEN 'rooms.write' WHEN 'websites.publish' THEN 'rooms.live' ELSE 'rooms.manage' END
  FROM platform_role_template_grants WHERE permission IN ('websites.read', 'websites.write', 'websites.publish', 'websites.settings')
  ON CONFLICT DO NOTHING;

  -- A role customized for Websites is customized for Rooms too, so the boot role sync keeps the copied grants.
  INSERT INTO role_app_overrides (organization_id, role_id, module_id, updated_by_id, updated_at)
  SELECT organization_id, role_id, 'rooms', updated_by_id, CURRENT_TIMESTAMP
  FROM role_app_overrides WHERE module_id = 'websites'
  ON CONFLICT DO NOTHING;

  -- Groups that give Websites give Rooms at the same level.
  INSERT INTO user_group_apps (organization_id, group_id, module_id, level)
  SELECT organization_id, group_id, 'rooms', level
  FROM user_group_apps WHERE module_id = 'websites'
  ON CONFLICT DO NOTHING;
  INSERT INTO platform_user_group_apps (group_id, module_id, level)
  SELECT group_id, 'rooms', level
  FROM platform_user_group_apps WHERE module_id = 'websites'
  ON CONFLICT DO NOTHING;

  -- Admin → Plans → Default apps: a niche whose new organizations start with Websites on also starts with Rooms on.
  UPDATE platform_settings ps
  SET value = (
    SELECT jsonb_object_agg(
      k,
      CASE
        WHEN k = 'byNiche' AND jsonb_typeof(v) = 'object' THEN (
          SELECT coalesce(jsonb_object_agg(n, CASE WHEN jsonb_typeof(l) = 'array' AND l ? 'websites' AND NOT l ? 'rooms' THEN l || '"rooms"'::jsonb ELSE l END), '{}'::jsonb)
          FROM jsonb_each(v) AS niches(n, l)
        )
        WHEN k = 'enabled' AND jsonb_typeof(v) = 'array' AND v ? 'websites' AND NOT v ? 'rooms' THEN v || '"rooms"'::jsonb
        ELSE v
      END
    )
    FROM jsonb_each(ps.value) AS entries(k, v)
  )
  WHERE ps.key = 'default_apps' AND jsonb_typeof(ps.value) = 'object' AND ps.value <> '{}'::jsonb;
END $$;
