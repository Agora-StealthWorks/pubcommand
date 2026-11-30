---
title: Organizations have their own logo, on the home page and the sign-in page
date: 2026-11-30
summary: An organization can now have its own logo and color (for example The Oxford Group), separate from its brands' logos (like MTA or The Oxford Club). Admins set it in Settings → General, and PubCommand staff can set it in the console. It shows on the organization's card on the home page and on its sign-in page.
apps: [settings, dashboard, console]
---

- New table `organization_branding` (migration `20261130130000_organization_branding`, RLS `tenant_isolation`): light and dark logo slots (bytes, mime, filename), `primary_color`, `updated_by_id`.
- Settings → General → **Organization logo** (`saveOrganizationBranding`, `settings.manage`) and console → an organization → **Organization logo** (`saveOrganizationBrandingConsole`, `platform.orgs.manage`, refuses deleted organizations). Shared save in `features/org-branding/server.ts` (same upload rules as brand logos, colors stored as lowercase `#rrggbb`). Audited to the org log (and the platform log from the console), `targetType: organization_branding`.
- Home cards use the organization's logo and color first (`/org-logo/<orgId>` on the app host, signed-in), else the first branded brand's as before.
- `<org>.<root>/login` shows the organization's logo and "Log in to <name>" when one is set (public `/org-logo` on the org host; `?slot=light|dark`). The console brand section is now titled **Brand branding**.
