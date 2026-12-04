-- Copy tools (module "copy-tools", modules/copy-tools): Big Ideas, Copy platforms, and Research Extractor shown as
-- its sub-item. Everyone who can use Research Extractor gets Copy tools: the same plans, switches, per-member app
-- access, role grants and exclusions are copied from "research" to "copy-tools". No new tables: Copy tools uses
-- copy_ideas, copy_platforms and copy_platform_gurus (20261204150000_promo_projects_copy_tools), and its email
-- template is a calendar_email_templates row of kind 'copy-platform' (per brand).
DO $$
BEGIN
  PERFORM set_config('app.bypass_rls', 'on', true);

  INSERT INTO plan_modules (plan_id, module_id)
  SELECT plan_id, 'copy-tools' FROM plan_modules WHERE module_id = 'research'
  ON CONFLICT DO NOTHING;

  INSERT INTO organization_modules (organization_id, module_id, enabled)
  SELECT organization_id, 'copy-tools', enabled FROM organization_modules WHERE module_id = 'research'
  ON CONFLICT DO NOTHING;

  INSERT INTO organization_app_access (organization_id, module_id, access, updated_by_id, updated_at)
  SELECT organization_id, 'copy-tools', access, updated_by_id, CURRENT_TIMESTAMP FROM organization_app_access WHERE module_id = 'research'
  ON CONFLICT DO NOTHING;

  INSERT INTO member_app_access (organization_id, user_id, module_id, level, updated_by_id, updated_at)
  SELECT organization_id, user_id, 'copy-tools', level, updated_by_id, CURRENT_TIMESTAMP FROM member_app_access WHERE module_id = 'research'
  ON CONFLICT DO NOTHING;

  INSERT INTO role_permissions (id, organization_id, role_id, permission, effect)
  SELECT gen_random_uuid(), organization_id, role_id, CASE permission WHEN 'research.read' THEN 'copy-tools.read' ELSE 'copy-tools.write' END, effect
  FROM role_permissions WHERE permission IN ('research.read', 'research.write')
  ON CONFLICT (role_id, permission) DO NOTHING;

  INSERT INTO exclusions (id, organization_id, permission, user_id, role_id, brand_id, workspace_id, reason, created_at)
  SELECT gen_random_uuid(), organization_id, CASE permission WHEN 'research.read' THEN 'copy-tools.read' ELSE 'copy-tools.write' END, user_id, role_id, brand_id, workspace_id, reason, CURRENT_TIMESTAMP
  FROM exclusions WHERE permission IN ('research.read', 'research.write');

  -- Platform role templates: the same copy, so the boot sync does not take the role grants above away again.
  INSERT INTO platform_role_template_grants (template_id, permission)
  SELECT template_id, CASE permission WHEN 'research.read' THEN 'copy-tools.read' ELSE 'copy-tools.write' END
  FROM platform_role_template_grants WHERE permission IN ('research.read', 'research.write')
  ON CONFLICT DO NOTHING;

  -- A role customized for Research Extractor is customized for Copy tools too, so the boot role sync keeps the copied grants.
  INSERT INTO role_app_overrides (organization_id, role_id, module_id, updated_by_id, updated_at)
  SELECT organization_id, role_id, 'copy-tools', updated_by_id, CURRENT_TIMESTAMP
  FROM role_app_overrides WHERE module_id = 'research'
  ON CONFLICT DO NOTHING;

  -- Groups that give Research Extractor give Copy tools at the same level.
  INSERT INTO user_group_apps (organization_id, group_id, module_id, level)
  SELECT organization_id, group_id, 'copy-tools', level
  FROM user_group_apps WHERE module_id = 'research'
  ON CONFLICT DO NOTHING;
  INSERT INTO platform_user_group_apps (group_id, module_id, level)
  SELECT group_id, 'copy-tools', level
  FROM platform_user_group_apps WHERE module_id = 'research'
  ON CONFLICT DO NOTHING;

  -- Admin → Plans → Default apps: a niche whose new organizations start with Research Extractor on also starts with Copy tools on.
  UPDATE platform_settings ps
  SET value = (
    SELECT jsonb_object_agg(
      k,
      CASE
        WHEN k = 'byNiche' AND jsonb_typeof(v) = 'object' THEN (
          SELECT coalesce(jsonb_object_agg(n, CASE WHEN jsonb_typeof(l) = 'array' AND l ? 'research' AND NOT l ? 'copy-tools' THEN l || '"copy-tools"'::jsonb ELSE l END), '{}'::jsonb)
          FROM jsonb_each(v) AS niches(n, l)
        )
        WHEN k = 'enabled' AND jsonb_typeof(v) = 'array' AND v ? 'research' AND NOT v ? 'copy-tools' THEN v || '"copy-tools"'::jsonb
        ELSE v
      END
    )
    FROM jsonb_each(ps.value) AS entries(k, v)
  )
  WHERE ps.key = 'default_apps' AND jsonb_typeof(ps.value) = 'object' AND ps.value <> '{}'::jsonb;
END $$;
