---
title: The home page shows every organization to super admins, in each organization's colors
date: 2026-11-30
summary: Super admins now see every organization on the PubCommand home page and can open any of them. Each organization's card uses its own logo and colors. The home page, Support, What's new, Downloads and Your settings now have the same left menu as the rest of PubCommand, and staff see the platform numbers there instead of on a separate Overview page.
apps: [dashboard, console]
---

- `apps/web/src/app/sites/app/page.tsx`: super admins (`SUPER_ADMIN`, 2FA done) list every non-deleted organization except the console workspace ("Super admin access" when not a member; `lib/org.ts` already lets them in). Cards use the first branded brand's `pub_brand_branding` (logo via `/brand-logo/<id>` on the org host, primary color for the banner border and the Open button; a dark-only logo sits on the color).
- Staff-only "Platform" stats (organizations, active staff, platform audit events) moved here from the console's Overview; the console `/` now redirects to `/orgs` and Overview left the console menu.
- New `AppHostShell` (`components/app-host-frame.tsx`) gives app host pages the shared `AppFrame` sidebar (logo, organization switcher, Home, What's new, Support, Downloads, Your settings, Platform console for staff) with the user menu at the top right. `AppFrame` takes `footer={false}` where the layout already renders the footer.
