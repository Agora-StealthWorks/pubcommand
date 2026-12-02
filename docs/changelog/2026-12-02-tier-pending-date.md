---
title: See when a pending tier arrives
date: 2026-12-02
summary: In the Promo Directory, hover "Pending" to see the day the promo's tier will be assigned.
apps: [promo-studio]
---

The tier needs the first 30 days of sales in Reporting. The directory now loads each code's first sale date
(`loadReportingFirstSales` in `features/promo-model/reporting-results.ts`) and sets `tierDue` on the row to the
earliest first sale plus 30 days. The Pending tooltip reads "Tier will be assigned on [date]"; promos with no sales
yet keep the general explanation.
