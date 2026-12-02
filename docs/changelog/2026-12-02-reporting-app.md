---
title: "Reporting: Sales and Pub Size for organizations"
date: 2026-12-02
summary: Reporting is now an app for organizations. It shows your own publications' sales and list sizes, with growth over 1 day, 7 days, 30 days and a year. List sizes are saved once a day, each morning after the sheet refreshes, so 1-day growth no longer shows 0 by mistake.
apps: [reporting, console]
---

- New organization module `reporting` (`modules/reporting`): `/reporting` (Sales) and `/reporting/pub-size` (Pub Size), permission `reporting.read`, plan entitlement `reporting`, finance brands only. Migration `20261202140000_reporting_app` gives it to every plan, organization switch, app-access override, member, role grant and exclusion that had Track Record (`performance` / `performance.read`), and to default-app lists that include Track Record.
- An organization only reads rows whose `item_code` is the pub code of a registry publication of a publisher (or publication) linked to it: `SalesFilters.orgId` and `pubSizeReport({ orgId })` add the same join the Promo Analyzer's results use (`ownCodesSql`). Filter dropdowns and breakdowns are scoped the same way; the breakdown goes through the organization's own server action. Sources stay console-only.
- The console Sales and Pub Size pages and the app share `SalesReport` (`features/reporting/sales-view.tsx`) and `PubSizeReport` (`pub-size-view.tsx`).
- Pub Size capture: a day's sizes are saved only once the sheet differs from the last day saved (see docs/REPORTING.md), so the hours before the morning refresh no longer copy yesterday's sizes under today's date.
