---
title: "Mini-Blog: a link color for space ads and stacks"
date: 2026-12-08
summary: "Space ads and ad stacks can now have their own link color, separate from the background and border colors, so an ad can stand out from the rest of the post."
apps: [miniblog]
---

- New optional `linkColor` (`#rrggbb`) on space ads and stacks, next to `bg` and `border` (`modules/miniblog/custom-ads.ts`). It is applied by setting `--mb-accent` on the ad's own element, so the headline, "Details here" link and stack header change and nothing else on the page does. The button keeps the Mini-Blog's button color.
- Editor: **Colors** row with **Link color**, **Background** and **Border**, each optional with its own color picker. Library ads get the same option.
- Stored inside the existing JSON columns; no migration.
