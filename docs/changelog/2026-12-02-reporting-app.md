---
title: "Reporting: Sales and Pub Size for organizations"
date: 2026-12-02
summary: Reporting is now an app for organizations. It shows sales for every publication, and list sizes with growth over 1 day, 7 days, 30 days and a year (your own publications first, or All). List sizes are saved once a day, each morning after the sheet refreshes, so 1-day growth no longer shows 0 by mistake.
apps: [reporting, console]
---

- New organization module `reporting` (`modules/reporting`): `/reporting` (Sales) and `/reporting/pub-size` (Pub Size), permission `reporting.read`, plan entitlement `reporting`, finance brands only. Migration `20261202140000_reporting_app` gives it to every plan, organization switch, app-access override, member, role grant and exclusion that had Track Record (`performance` / `performance.read`), and to default-app lists that include Track Record.
- Sales shows every organization's sales, like the console; the ◆ Promo Analyzer links are limited to the organization's own promos. Pub Size has an **Org only** (default) / **All** toggle (`?scope=all`): Org only reads codes of registry publications of a publisher (or publication) linked to the organization (`pubSizeReport({ orgId })`, the same join as the Promo Analyzer's results). Sources stay console-only.
- The console Sales and Pub Size pages and the app share `SalesReport` (`features/reporting/sales-view.tsx`) and `PubSizeReport` (`pub-size-view.tsx`).
- Pub Size capture: a day's sizes are saved only once the sheet differs from the last day saved (see docs/REPORTING.md), so the hours before the morning refresh no longer copy yesterday's sizes under today's date.
- Pub Size is read once each morning at 7:30 AM Eastern (job `reporting.pub-sizes`, cron `30 7-9 * * *`): the 8:30 and 9:30 runs only read when today has not been saved yet. **Read now** still reads at any time.
- The daily sales sheet is read every hour at :30 instead of :11 (job `reporting.sales-capture`), so 7:30 AM Eastern, after Agora's morning refresh, is a read.
