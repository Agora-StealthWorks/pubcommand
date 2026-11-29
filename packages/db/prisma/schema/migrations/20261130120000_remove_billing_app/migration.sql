-- The Billing app is gone (no plans to bill in the product). Remove what pointed at it, so no
-- organization, role or default list still carries it. Plans themselves stay: every organization
-- keeps a plan, which sets the apps it starts with.
-- Production migrates as a superuser; bypass_rls also covers a non-superuser migration role.
SELECT set_config('app.bypass_rls', 'on', true);
DELETE FROM "plan_modules" WHERE "module_id" = 'billing';
DELETE FROM "organization_modules" WHERE "module_id" = 'billing';
DELETE FROM "organization_app_access" WHERE "module_id" = 'billing';
DELETE FROM "member_app_access" WHERE "module_id" = 'billing';
DELETE FROM "role_app_overrides" WHERE "module_id" = 'billing';
DELETE FROM "user_group_apps" WHERE "module_id" = 'billing';
DELETE FROM "platform_user_group_apps" WHERE "module_id" = 'billing';
DELETE FROM "role_permissions" WHERE "permission" IN ('billing.read', 'billing.manage');
DELETE FROM "exclusions" WHERE "permission" IN ('billing.read', 'billing.manage');
DELETE FROM "platform_role_template_grants" WHERE "permission" IN ('billing.read', 'billing.manage');
UPDATE "platform_role_templates" SET "known_modules" = array_remove("known_modules", 'billing') WHERE 'billing' = ANY("known_modules");
DELETE FROM "app_cards" WHERE "module_id" = 'billing';
