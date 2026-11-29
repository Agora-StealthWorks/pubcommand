---
title: Roles and groups set once for every organization
date: 2026-11-29
summary: PubCommand now sets the standard roles for every organization, and organization admins can still change them for their own team or reset them back. Admins can also make groups, so a set of people gets the same extra app access at once.
apps: [settings, console]
---

- **Platform roles** (console `/roles`, super admins): `platform_role_templates` + `platform_role_template_grants`. Owner, Admin, Editor and User are built in (seeded on boot; a new app's defaults are added once, tracked in `known_modules`); staff can add roles such as Copywriter, set apps with the per-app table, rename and delete. Each organization has a role linked by `roles.template_id`.
- **Org overrides** (Settings → Roles & access → Roles): per app, a platform role is **Platform default** or **Customized here** (`role_app_overrides`). Changing an app customizes it; **Reset to platform default** (or setting it back to the platform value) follows the platform again. The Owner is locked; the Admin keeps user and role management; platform roles cannot be renamed or deleted inside an organization. Sync (`packages/db/src/role-templates.ts`) is idempotent and runs on boot, on organization create and after staff edits.
- **Groups**: platform groups (`platform_user_groups`, `_members`, `_apps`; console Roles & groups → Groups) apply in every organization their members belong to; organization groups (`user_groups`, `user_group_members`, `user_group_apps`; Settings → Roles & access → Groups, `settings.roles.manage`) apply only there and only to apps the organization has. Platform groups show read-only in organizations. Groups only add access; a person's own app access in Settings → Users still wins, and entitlements cap everything.
- Migration `20261129190000_role_templates_and_groups`. Audits: `role`, `user_group` (org), `platform_role_template`, `platform_user_group` (console). See `docs/ARCHITECTURE.md` (Roles and groups) and `modules/settings/README.md`.
