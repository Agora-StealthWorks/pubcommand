---
title: "Mini-Blog: a border color for the look, headline alignment and sizes for ads, and a clearer Save"
date: 2026-12-08
summary: "In a Mini-Blog's Look settings you can now pick a border color separate from the link color. Space ads and ad stacks can center their headline and use bigger or smaller text. On posts, the Save button now stays at the bottom of the screen and tells you when you have unsaved changes."
apps: [miniblog]
---

- **Border color** (`text_sites.border_color`, optional, migration `20261210110000_miniblog_border_color`): Settings → Look. When set it outlines the content box, archive list, sign-up box and space ads (`--mb-card-line`) and the "Action to take" box in both styles (`--mb-border`, `--mb-action-border`). Empty keeps the theme's borders and, on the boxed action box, the link color, as before. `lookFrom` exposes `ownBorder` and `borderColor`.
- **Ad text style**: space ads and stacks get `align` (left/center/right, the headline and stack header), `headlineSize` (12–48 px) and `textSize` (11–28 px), parsed and clamped in `modules/miniblog/custom-ads.ts` and applied as CSS variables (`--mb-ad-align`, `--mb-ad-h`, `--mb-ad-t`) on the ad only. Stored in the existing JSON.
- **Post editor save bar**: the buttons sit in a sticky bar at the bottom of the form with "Unsaved changes" / "Saving…" / "All changes saved" (buttons off while saving; the editor remounts after each save so the state resets); Save is the main button; closing or reloading with unsaved changes asks first. Ad style controls fold under **Style** unless one is set.
