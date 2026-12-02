---
title: "Icons for the console menu"
date: 2026-12-02
summary: "Platform staff can now give the admin console's menu items round icons, like the organization menu. Turn them on with Show icons in the console menu (they're off until you do)."
apps: [console]
---

- Console → Apps → **Menu & icons** → **Admin console menu** → **Icons**: a light/dark upload per console entry and page (same rules as organization icons: PNG, JPEG or WebP, 512 KB), stored on `app_cards` with ids `admin-<key>` (`adminIconId`, `adminIconItems` in `features/navigation/admin-nav.ts`).
- **Show icons in the console menu** switch, off by default: `showIcons` in the `admin_menu` setting (`setAdminMenuIcons` in `server/menu-actions.ts`, audit `admin_menu.icons_toggled`). Saving the order or resetting it keeps the switch.
- `AdminNav` (`components/admin-nav.tsx`) gets the icons from `adminNavIconImages` (`features/navigation/admin-nav-icons.ts`) in `components/admin-shell.tsx` and `components/app-host-frame.tsx`. On: entries show their icon, or two letters; pages show their icon when uploaded. Off: unchanged (two letters only when collapsed).
