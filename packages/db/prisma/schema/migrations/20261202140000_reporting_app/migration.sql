-- Reporting becomes an organization app (module "reporting", modules/reporting): Sales and Pub Size for the
-- organization's own publications. Whoever has Track Record gets it too: the same plans, switches, staff overrides,
-- per-member app access, role grants and exclusions are copied from "performance" to "reporting".
-- One DO block so the bypass_rls setting covers every statement (several of these tables force RLS).
DO $$
BEGIN
  PERFORM set_config('app.bypass_rls', 'on', true);

  INSERT INTO plan_modules (plan_id, module_id)
  SELECT plan_id, 'reporting' FROM plan_modules WHERE module_id = 'performance'
  ON CONFLICT DO NOTHING;

  INSERT INTO organization_modules (organization_id, module_id, enabled)
  SELECT organization_id, 'reporting', enabled FROM organization_modules WHERE module_id = 'performance'
  ON CONFLICT DO NOTHING;

  INSERT INTO organization_app_access (organization_id, module_id, access, updated_by_id, updated_at)
  SELECT organization_id, 'reporting', access, updated_by_id, CURRENT_TIMESTAMP FROM organization_app_access WHERE module_id = 'performance'
  ON CONFLICT DO NOTHING;

  INSERT INTO member_app_access (organization_id, user_id, module_id, level, updated_by_id, updated_at)
  SELECT organization_id, user_id, 'reporting', level, updated_by_id, CURRENT_TIMESTAMP FROM member_app_access WHERE module_id = 'performance'
  ON CONFLICT DO NOTHING;

  INSERT INTO role_permissions (id, organization_id, role_id, permission, effect)
  SELECT gen_random_uuid(), organization_id, role_id, 'reporting.read', effect
  FROM role_permissions WHERE permission = 'performance.read'
  ON CONFLICT (role_id, permission) DO NOTHING;

  INSERT INTO exclusions (id, organization_id, permission, user_id, role_id, brand_id, workspace_id, reason, created_at)
  SELECT gen_random_uuid(), organization_id, 'reporting.read', user_id, role_id, brand_id, workspace_id, reason, CURRENT_TIMESTAMP
  FROM exclusions WHERE permission = 'performance.read';

  -- Admin → Plans → Default apps: a niche whose new organizations start with Track Record on also starts with Reporting on.
  UPDATE platform_settings ps
  SET value = (
    SELECT jsonb_object_agg(
      k,
      CASE
        WHEN k = 'byNiche' AND jsonb_typeof(v) = 'object' THEN (
          SELECT coalesce(jsonb_object_agg(n, CASE WHEN jsonb_typeof(l) = 'array' AND l ? 'performance' AND NOT l ? 'reporting' THEN l || '"reporting"'::jsonb ELSE l END), '{}'::jsonb)
          FROM jsonb_each(v) AS niches(n, l)
        )
        WHEN k = 'enabled' AND jsonb_typeof(v) = 'array' AND v ? 'performance' AND NOT v ? 'reporting' THEN v || '"reporting"'::jsonb
        ELSE v
      END
    )
    FROM jsonb_each(ps.value) AS entries(k, v)
  )
  WHERE ps.key = 'default_apps' AND jsonb_typeof(ps.value) = 'object' AND ps.value <> '{}'::jsonb;
END $$;
