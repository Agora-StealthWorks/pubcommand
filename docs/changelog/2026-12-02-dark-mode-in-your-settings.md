---
title: "Dark mode moved to Your settings"
date: 2026-12-02
summary: "Dark mode is now in Your settings, under Appearance. It's saved to your account, so it follows you to every organization, the console and any computer."
apps: [dashboard, console]
---

- **Your settings → Appearance** (`app.<root>/account#appearance`): Light mode / Dark mode radio cards and **Save appearance** (`saveMyTheme` in `server/account-actions.ts`). Stored on `users.theme` ("dark" or null; migration `20261202140000_user_theme`) by `setOwnTheme` (`packages/db/src/profile.ts`), audited as `account.theme.updated`.
- The theme reaches every shell through `loadUserBadge` → `UserMenuModel.theme` → `AppFrame theme=…`, which writes `data-theme` on `<html>` before paint (`themeScript` in `components/sidebar-state.tsx`) and removes it when the frame unmounts. It replaces the per-browser `pc-theme` setting.
- The sidebar's **Dark mode** button is gone; **Collapse menu** stays (still per browser).
- The footer shows the white "By Agora StealthWorks" logo (`public/brand/agora-stealthworks-horizontal-white.svg`) in dark mode and the black one in light mode.
