---
title: "Rename menu apps and sections"
date: 2026-12-02
summary: "Platform staff can now rename any app or section in the left menu with a small pencil next to its name, in Apps → Menu & icons. The console menu's entries and pages can be renamed the same way."
apps: [console]
---

- **Organizations menu** (`/apps/menu`): a pencil (`features/app-cards/rename-name.tsx`) next to every section (except Pinned, which has no heading) and app. Section names are stored in the `sidebar_menu` setting as `label` (`features/navigation/menu-layout.ts`, shown via `OrgNavGroup.label`). App names are written to the app's `app_cards.name` (the same field as Apps → Configure → Card name; empty or the built-in name clears it), audited `app_card.renamed`. Saved with **Save menu order**; **Back to the built-in order** resets order and section names, not app names.
- **Admin console menu** (`/apps/menu?menu=console`): the same pencil for entries and pages, stored as `labels` in the `admin_menu` setting and applied by `applyAdminMenuLayout`.
- Names are 40 characters at most; a renamed item shows its built-in name in brackets in the editor.
- Fix: an app's sub-menu in the organization sidebar (Track Record, Promos, Websites…) now opens only while you are inside that app and is closed everywhere else. It used to be remembered per browser (`pc-sidebar-open`), so an app opened once stayed open on every page (`components/sidebar-app.tsx`).
