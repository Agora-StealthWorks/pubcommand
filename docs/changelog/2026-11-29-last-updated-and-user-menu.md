---
title: Guides show when they were last updated; your menu sits at the far right
date: 2026-11-29
summary: Every Platform Support guide now shows the date it was last updated, so you know how fresh it is. Your picture and menu now sit at the far right of the top bar, after the organization and brand menus.
apps: [getting-help, support, dashboard]
---

- **Last updated:** `lastUpdatedLabel()` in `features/platform-support/view.tsx` renders the article's `updated_at` (set when a repository sync changes the content or a super admin saves an edit). It's shown under each guide on `app.<root>/support`, in Related guides, under the title on the guide page, and in the console's Platform Support list. `ArticleSummary` now carries `updatedAt`.
- **Top bar order:** `components/org-shell.tsx` and `components/admin-shell.tsx` render the organization switcher (and the Brand picker in organizations) first, then `UserMenu` last, at the far right. On phones the pickers stay in the sidebar drawer.
