---
title: Promo Directory — every promo in one table
date: 2026-12-01
summary: Promo Analyzer now opens on the Promo Directory, a table of every promo with its publisher, codes, mail date, how it really sold (tier) and its prediction. Search and filter right above the table, switch between Ours and Market, and click a row to open the promo. The promo list box that sat on top of the other tabs is gone.
apps: [promo-studio]
---

- `/promo-studio` (org sites and the console mirror) is now the **Promo Directory**; the create form moved to `/promo-studio/new` (**+ Upload promo**). `createPromo` upload errors return there.
- New `apps/web/src/features/promo-model/directory.ts` (`listDirectory({ organizationId, brandId, scope, filters, sort, page })`) and pure `directory-core.ts` (`tierOfRank`, `mailDateOf`, `parseDirectoryParams`, `directoryHref`, `filterRows`, `sortRows`, `pageRows`). Ours is a tenant read of the brand's promos (not deleted, not merged); Market uses `listMarketPromos`. Pulls (`promo_pulls`, `kind = current`, the promo's bucket), predictions and Reporting mail dates (`sales_records`) are platform reads.
- Tier from the current pull rank: Top 10% ≥ 0.9, Upper 0.65–0.9, Middle 0.35–0.65, Lower 0.1–0.35, Bottom 10% < 0.1. Mail date: the promo's mail month → Reporting's earliest mail date → testbed mail month → run start date (greyed). Predicted: current band, "backtest" unless the prediction's context is `pre_mail`. No money fields.
- Filter bar directly above the table (Ours/Market, search, publisher, publication, type, tier, predicted band, mail month range, sort), wrapping on mobile; active filters as removable chips with **Clear filters**; 50 rows a page; query params `scope`, `q`, `publisher`, `pub`, `type`, `tier`, `band`, `from`, `to`, `sort`, `page`.
- The promo-studio layout no longer renders the Ours/Market list sidebar; every tab renders full width. The tab bar starts with **Promo Directory**; the publishers/gurus tab (`/promo-studio/directory`) is now labelled **Publishers & gurus**; promo profiles show "← Promo Directory".
- Tests: `directory-core.test.ts` (tier mapping, mail-date order, params, filter/sort/page) and `directory.test.ts` (Ours excludes merged, deleted and other organizations' promos; Market rows carry no money).
