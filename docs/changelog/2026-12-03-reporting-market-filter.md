---
title: "Reporting Sales: Financial and Health"
date: 2026-12-03
summary: "Reporting's Sales page has new Market buttons: All, Financial and Health, so you can see Agora Health's sales on their own or with everything else. Financial organizations open on Financial and health organizations open on Health, and one click shows All."
apps: [reporting]
---

- **Market buttons** on Reporting → Sales (console and organizations): **All**, **Financial**, **Health** (`?mkt=all|financial|health`).
- **How a row's market is decided.** Read at query time from the Publications registry, by the same affiliate match as the
  Affiliate column (`features/reporting/queries.ts` `SALES`): the publisher (or a brand's publisher) with feed `HEALTH`, or a
  publisher anywhere under a live `HEALTH` group, is Health; everything else, unmatched affiliates included, is Financial. Nothing is copied onto
  `sales_records`, so changing a publisher's feed in Publications moves its sales at once.
- **Defaults.** The console opens on All. An organization opens on its brand's niche (finance → Financial, health → Health,
  `marketOfNiche` in `view-options.ts`); the choice is kept in the URL, so breakdowns and paging stay on it.
- **Health brands can open Reporting.** The app card (`lib/apps.ts` niches) and `reportingAccess()` now allow finance and health
  brands (general brands still not), so health brands also see Joe's Live Boards and Pub Size. An organization still needs the
  `reporting` entitlement and role grants switched on.
- The dropdowns list only the chosen market's values, and changing the market clears them.
- The AI tools `reporting_sales` and `sales_report` / `sales_breakdown` take an optional `market`.
- Agora Health's sales come in through the same daily sales sheet, under their own Affiliate names. Their publishers must be in
  Publications with the Health feed (or under the Agora Health group) to count as Health.
