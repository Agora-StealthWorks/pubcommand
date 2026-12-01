---
title: Promos menu — Promo Directory, Promo Analyzer and Promo Model
date: 2026-12-01
summary: Everything about promos now sits under one Promos item in the left menu, with Promo Directory, Promo Analyzer and Promo Model underneath. The new Promo Model page explains the prediction and shows how it is doing for your organization. The Promo Directory now shows easy-to-tap cards on phones.
apps: [promo-studio, console]
---

- Module `promo-studio` (id, slug, permissions unchanged) is displayed as **Promos** (manifest `name`, dashboard card in `lib/apps.ts`). Manifest `nav`: Promos `/promo-studio`, then sub-items Promo Directory `/promo-studio`, Promo Analyzer `/promo-studio/new` (with `match` prefixes for copy-lab, performance, lessons, directory, bulk, training), Promo Model `/promo-studio/model`, all `promo.read`.
- `ModuleNavItem.match?` (packages/core): extra path prefixes that count as a sub-item. `features/navigation/org-nav-items.ts`: `activeSubHref` (longest href or match prefix wins) and `sidebarItems` (a sub-item at the app's own href names the overview instead of "Overview"). `org-nav.tsx` and `sidebar-app.tsx` use them.
- `InsightsNav` tabs: **Upload & score** (`/promo-studio/new`), Copy lab, Performance, Lessons, Publishers & gurus, Bulk re-analyze, Training library. The Promo Directory no longer shows the tab bar; `/promo-studio/new` does and is titled **Promo Analyzer**.
- New page `/promo-studio/model` (org + console mirror, `promo.read`, read-only): model card, rules with status `held`, and the organization's own tracking from `features/promo-model/org-model.ts` (`loadOrgModel`, `summarizeOrgModel`; `loadTrackedPredictions(tx, { orgId })`). Band averages only from 30 judged pre-mail predictions. No revenue or orders.
- Console sidebar (`admin-nav.ts`): the **Promo Analyzer** and **Promo model** links are replaced by a **Promos** group: Promo Directory `/promo-studio` and Promo Analyzer `/promo-studio/new` (manageBrain), Promo Model `/promo-model` (viewReporting). New `AdminNavLink.notActive` keeps the Analyzer's tool pages from highlighting Promo Directory.
- Promo Directory on phones (below 768px): one tappable card per promo instead of the wide table; the filter bar becomes a two-column grid (full-width search and Apply, selects two per row). No sideways scroll at 390px.
