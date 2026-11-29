---
title: Console: a simpler menu, one Users table and a new Apps page
date: 2026-11-29
summary: The PubCommand console has a shorter, grouped menu. All users and staff are in one table, and the new Apps page lets staff turn an app off for everyone, set its dashboard card and choose which apps new organizations start with.
apps: [console]
---

- **Sidebar** (`features/navigation/admin-nav.ts`, `components/admin-shell.tsx`): top-level Overview, Organizations, Users, Domains, Apps, Roles & groups, Promo Analyzer, VidRipper, iSpy, Track Record, plus groups **Master Brain** (Brain, BrainChat) and **Platform Settings** (Overview at `/platform`, Emails, Usage, AI Agents, Changelog, Support knowledge). Groups open while one of their pages is current; the ⌘K palette lists the same pages ("Master Brain › BrainChat").
- **Users** (`/users`, `components/users-console.tsx`): one table of every account (people and staff) with organizations, org roles, staff role, 2FA, last active, status, created. Filters: search, **Staff only**, **Disabled**. **Add a staff member** and the staff role change live here; `/staff` redirects to `/users?staff=1`.
- **Organizations** (`/orgs`, `components/organizations-console.tsx`): a table (name, slug, brands, members, apps on, status, created) with **Edit** (console page) and **Open org** (the organization's own site in a new tab); Active / Deleted tabs.
- **Apps** (`/apps`): **Turn off for everyone** (`platform_settings.disabled_apps`, enforced in `moduleAllowed` / `loadEntitlementStates`; Settings can never be turned off; no data deleted), per-app **Configure** (the old App cards: name, on the dashboard, image, order), and **Defaults by niche** (`platform_settings.default_apps` `{ byNiche }`, niches without a list fall back to General; `packages/core/src/app-availability.ts`). Audits: `platform.app.disabled` / `platform.app.enabled`, `platform.default_apps.changed` / `.cleared`, `app_card.*`.
- **Plans removed** from the console: `/plans` and `/app-cards` redirect to `/apps`. Plan rows stay; new organizations get the default plan.
- **Emails**: Layout → **Logo width in the masthead** (80–400 px, default 240), stored as `layout.logoWidth` in `system_email_copy`, audited `system_email.layout.updated`. See `docs/EMAILS.md`, `docs/APP-CARDS.md`, `docs/ARCHITECTURE.md` (Console navigation).
