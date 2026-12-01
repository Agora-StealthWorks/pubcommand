---
title: Console menu: Admin Settings moved to the bottom
date: 2026-12-01
summary: In the platform console, Admin Settings is now the last item in the left menu. A small "Admin Panel:" label sits at the top of the menu.
apps: [console]
---

- `ADMIN_NAV` in `apps/web/src/features/navigation/admin-nav.ts` lists the Admin Settings group last.
- `AdminNav` shows a small "Admin Panel:" caption above the links, on the console and on app.<root> for staff.
