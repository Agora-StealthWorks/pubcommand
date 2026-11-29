---
title: Reporting: Pub type buttons, group by Affiliate, opens on yesterday
date: 2026-11-29
summary: Reporting now opens on yesterday's sales. New Pub type buttons (All, Front-End, Back-End, Product) narrow the report, and Group by has a new Affiliate option.
apps: [console]
---

- Pub type buttons filter on the sheet's Pub Type column (new `sales_records.pub_type`, filled in from rows already saved). Matching ignores case, spaces and dashes.
- Group by Affiliate: one row per affiliate; a row opens to that affiliate's sales by pub.
- The default date range is yesterday (it was the last 30 days).
- Header names from Agora's sheets are matched automatically: "Day(Transaction Date)" (sale date), "IRIS Promotion Link" (IRIS link), "Pub Type".
- Saving a new column mapping reads the daily sheet again, so the day already saved picks up the new mapping.
