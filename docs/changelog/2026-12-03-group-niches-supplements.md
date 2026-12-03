---
title: "Publishing groups can have more than one niche, and supplements are products"
date: 2026-12-03
summary: "A publishing group like Agora can now be both FinPub and Health, so MAHA Movie and NewMarket Health sit under Agora. Supplements are now a publication type of their own."
apps: [console, ispy, reporting, pubsetup]
---

- **Group niches** (migration `20261203180000_group_niches_supplements`): new `ispy_publishers.feeds` (text array,
  groups only). A group's **Settings** in Publications → Manage has **Niches** checkboxes (FinPub, Health) instead of
  one Feed. `feed` keeps the first niche. Existing groups are backfilled with their one feed.
- A group shows on the Manage page, Org chart and the Master Brain registry note of every feed it has (`inFeedWhere`
  in `modules/ispy/types.ts`), each with only that feed's publishers. The publisher profile shows "FinPub + Health".
- Reporting's market: a group passes Health down to its members only when Health is its only niche. In a mixed group
  each member counts by its own feed.
- Agora is set to FinPub + Health, and live publishers named or also called MAHA / MAHA Movie / NewMarket /
  NewMarket Health that were in no group are put under Agora (only when exactly one live Agora group exists).
- **Supplement** publication type (key `supplement`, graded as its own group, like Pro): supplements are products,
  recorded as publications of their brand.
- Brain Map: a group with several niches has a node in each niche (`publisher:<id>` for the first,
  `publisher:<id>:<niche>` for the others); each member sits under the node of its own niche.
- Publishers list shows "FinPub + Health" for such a group and lists it under either feed filter. Merging two groups
  keeps every niche either had. Saving a non-group publisher clears its niche list.
