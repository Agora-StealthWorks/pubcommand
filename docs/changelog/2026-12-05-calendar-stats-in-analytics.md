---
title: "Calendar: Send stats is now part of Analytics"
date: 2026-12-05
summary: "The Send stats tab is gone: its list of sends is now the Sends table at the bottom of Analytics. One period picker at the top sets the dates for the charts and the table. Every number still comes from your email sends in Reporting."
apps: [editorial, reporting]
---

- **One page.** `/editorial/analytics` shows the charts and totals, then a **Sends** section (the old Send stats
  table: each send with the issue it matched, "No issue" with an **Add issue** link, 100 per page). The table is paged
  in SQL (a COUNT plus LIMIT/OFFSET, newest first) and matches only the shown page's (publication, day) keys, so the
  old 5,000-send cap and its warning are gone. The Send stats tab is removed from the Calendar's tabs and its manifest route.
- **One period control** (`modules/editorial/analytics.ts` `analyticsPeriod`): last 30 or 90 days, 6 or 12 months
  (default) or 2 years, ending today or at `?to=`; a typed `?from=&to=` range of up to two years is kept as a custom
  period. The charts' own period select was removed; the week/month/quarter choice stays. Charts start at the
  week, month or quarter that holds the period's first day, so the first point is a whole bucket; totals keep the
  exact period (`bucketStart`, `chartDataFrom`, `chartRows`).
- **Old links.** `/editorial/stats` redirects to Analytics, keeping `days`, `from` and `to` (`statsRedirect`). An old
  "last 7 days" link becomes a 7-day custom period.
- **One source.** Every editorial stat reads Reporting's email send records (`mailing_sends`) through
  `apps/web/src/features/calendar/send-stats.ts`: the issue box (`issueSendStats`), the List chip (`statsForIssues`),
  Analytics charts (`brandDailyTotals`), the Sends table (`matchedRange` → `loadBrandSends`) and What's Working (`matchedIssuesBetween`).
  No Calendar-side counts, Airtable data or copied stats on `calendar_issues` are read.
- Access is unchanged: Reporting's rules (`sendStatsAccess` → `reportingAccess()`), with the tab hidden otherwise.
