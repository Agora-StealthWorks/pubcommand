---
title: Admin Settings at the top, organization logos, and renaming that sticks
date: 2026-11-30
summary: In the console, Admin Settings now sits at the top of the menu, and every organization shows its logo in the list and on its page. Changing an organization's name in its Settings now renames it everywhere. Super admins also see the console's own workspace on the home page.
apps: [console, settings, dashboard]
---

- `features/navigation/admin-nav.ts`: the "Platform Settings" group is now **Admin Settings** and comes first, above Organizations.
- `features/orgs/org-logo.ts` (`consoleOrgLogos`): each organization's logo is its own **Organization logo** (`organization_branding`, `/orgs/<org>/org-logo/<slot>`), else its first branded brand's (`/orgs/<org>/brand-logo/<brand>/<slot>`); a dark-only logo sits on its main color. It's shown in the Organizations table and the organization page header, with an initial tile when there's no logo.
- `server/org-actions.ts` `updateSettings`: Settings → General → **Display name** now also updates `organizations.name`, which the menus, switcher, console and home cards read. Migration `20261130140000_org_name_from_display_name` carries earlier renames across.
- Home (`app/sites/app/page.tsx`): super admins' **All organizations** now includes the console workspace (`pubcommand-console`).
