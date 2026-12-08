---
title: "Rooms: choose how big the logo is"
date: 2026-12-08
summary: "On a room's Branding page you can now set the logo size. Type a height in pixels, press Save theme, and open rooms update right away."
apps: [rooms]
---

## What is new

Rooms → a room → **Branding** has a **Logo size** box under Logos: the logo's height in the room header,
in pixels, from 24 to 160 (default 56). It is saved with **Save theme** and the preview at the top uses it.
**Reset to the brand's branding** sets it back to 56 px, because brands have no logo-size setting.

## How it works

- The theme field is `logoHeight`, a whole number sent to Webinar Rooms' `POST /api/admin/themes` and
  `PATCH /api/admin/themes/:id`, and read back on `GET` (Webinar Rooms commit "Theme: adjustable logo height").
- `modules/rooms/rooms.ts`: a new `size` field kind in `THEME_FIELDS` (`LOGO_HEIGHT` = 24–160, default 56).
  `parseThemeForm` accepts only whole numbers in range; `themeApiBody` sends it as a number;
  `themeFromBranding` fills the default, so a reset restores 56.
- Saving still writes the `rooms.theme.updated` (or `rooms.theme.reset_to_brand`) audit row.
