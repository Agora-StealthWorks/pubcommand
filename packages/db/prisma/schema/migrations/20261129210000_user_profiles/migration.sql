-- User profiles (Your settings, app.<root>/account): position, primary organization, social links,
-- and a profile picture in its own table so loading a user never loads image bytes.
-- user_avatars is a platform table like users (no organization_id, no RLS).
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "position" TEXT;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "primary_organization_id" UUID;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "socials" JSONB;

CREATE TABLE IF NOT EXISTS "user_avatars" (
    "user_id" UUID NOT NULL,
    "mime" TEXT NOT NULL,
    "data" BYTEA NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "user_avatars_pkey" PRIMARY KEY ("user_id")
);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_avatars_user_id_fkey') THEN
    ALTER TABLE "user_avatars" ADD CONSTRAINT "user_avatars_user_id_fkey"
      FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- VidRipper becomes its own organization app (module "vidripper", modules/vidripper). Everyone who
-- could use videos through iSpy keeps them: the same plans, switches, staff overrides, per-member
-- app access, role grants and exclusions are copied from "intel" to "vidripper". One DO block so
-- the bypass_rls setting covers every statement (several of these tables force RLS).
DO $$
BEGIN
  PERFORM set_config('app.bypass_rls', 'on', true);

  INSERT INTO plan_modules (plan_id, module_id)
  SELECT plan_id, 'vidripper' FROM plan_modules WHERE module_id = 'intel'
  ON CONFLICT DO NOTHING;

  INSERT INTO organization_modules (organization_id, module_id, enabled)
  SELECT organization_id, 'vidripper', enabled FROM organization_modules WHERE module_id = 'intel'
  ON CONFLICT DO NOTHING;

  INSERT INTO organization_app_access (organization_id, module_id, access, updated_by_id, updated_at)
  SELECT organization_id, 'vidripper', access, updated_by_id, CURRENT_TIMESTAMP FROM organization_app_access WHERE module_id = 'intel'
  ON CONFLICT DO NOTHING;

  INSERT INTO member_app_access (organization_id, user_id, module_id, level, updated_by_id, updated_at)
  SELECT organization_id, user_id, 'vidripper', level, updated_by_id, CURRENT_TIMESTAMP FROM member_app_access WHERE module_id = 'intel'
  ON CONFLICT DO NOTHING;

  INSERT INTO role_permissions (id, organization_id, role_id, permission, effect)
  SELECT gen_random_uuid(), organization_id, role_id, CASE permission WHEN 'intel.read' THEN 'vidripper.read' ELSE 'vidripper.write' END, effect
  FROM role_permissions WHERE permission IN ('intel.read', 'intel.write')
  ON CONFLICT (role_id, permission) DO NOTHING;

  INSERT INTO exclusions (id, organization_id, permission, user_id, role_id, brand_id, workspace_id, reason, created_at)
  SELECT gen_random_uuid(), organization_id, CASE permission WHEN 'intel.read' THEN 'vidripper.read' ELSE 'vidripper.write' END, user_id, role_id, brand_id, workspace_id, reason, CURRENT_TIMESTAMP
  FROM exclusions WHERE permission IN ('intel.read', 'intel.write');

  -- Admin → Plans → Default apps: a niche whose new organizations start with iSpy on also starts with VidRipper on.
  UPDATE platform_settings ps
  SET value = (
    SELECT jsonb_object_agg(
      k,
      CASE
        WHEN k = 'byNiche' AND jsonb_typeof(v) = 'object' THEN (
          SELECT coalesce(jsonb_object_agg(n, CASE WHEN jsonb_typeof(l) = 'array' AND l ? 'intel' AND NOT l ? 'vidripper' THEN l || '"vidripper"'::jsonb ELSE l END), '{}'::jsonb)
          FROM jsonb_each(v) AS niches(n, l)
        )
        WHEN k = 'enabled' AND jsonb_typeof(v) = 'array' AND v ? 'intel' AND NOT v ? 'vidripper' THEN v || '"vidripper"'::jsonb
        ELSE v
      END
    )
    FROM jsonb_each(ps.value) AS entries(k, v)
  )
  WHERE ps.key = 'default_apps' AND jsonb_typeof(ps.value) = 'object' AND ps.value <> '{}'::jsonb;
END $$;
