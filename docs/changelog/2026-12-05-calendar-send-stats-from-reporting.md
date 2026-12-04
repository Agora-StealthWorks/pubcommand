---
title: "Calendar: send stats, Analytics and What's Working are back, from Reporting"
date: 2026-12-05
summary: "The Calendar shows how each issue did again: open rate, click rate and revenue, on the issue page and in the list. Analytics and What's Working are back too. The numbers come by themselves from Reporting, so there is nothing to upload. The Airtable sync was removed."
apps: [editorial, reporting]
---

- **Source.** Reporting → Mailings (`mailing_sends`, read each morning by `reporting.mailings`). Nothing is imported or
  copied: `apps/web/src/features/calendar/send-stats.ts` works stats out when a page opens.
- **A brand's sends** (`brandRegistryPublications`): a send's registry publication stands for a Calendar publication
  code when it is linked to the brand's Publication Setup record, else when it has the same pub code and is tagged to
  the brand or organization in the registry. Another publisher's publication with the same code never counts.
- **Matching** (`modules/editorial/stats.ts` `matchSendsToIssues`, reusing the old subject scoring): mail date +
  publication, subject line as the tie-breaker. An issue can have several sends (several lists); its stats are their
  sum with weighted rates (`sumSends`).
- **Access** (`send-stats-access.ts`): Reporting's rules via `reportingAccess()`, with the market locked to the
  brand's. Analytics, What's Working and Send stats tabs only show to people who can open Reporting.
- **Pages.** Issue page: Send stats box with each matched send linking to `/reporting/mailings/[sendId]`. List: green
  open · click chip on mailed issues. Analytics: two years of the brand's sends (`analytics.ts`, `toSendRow` now takes a
  mailing send; the unsubscribe rate is gone because the mailing sheet has none). What's Working: last 30 days of issues
  ranked by their summed sends; AI feature `editorial.whats-working`. Send stats: the brand's sends for 7/30/90 days
  with the issue each matched, or "No issue".
- **Removed:** the CSV import (`features/calendar/stats.ts`, `stats-import-form.tsx`, `importStatsAction`) and the
  list-mapping actions. The flags `SEND_STATS_ENABLED`, `WHATS_WORKING_ENABLED`, `EDITORIAL_ANALYTICS_ENABLED` and
  `AIRTABLE_SYNC_ENABLED` are gone. Old tables stay untouched: `calendar_send_stats`, `calendar_stat_imports`,
  `calendar_list_mappings` (still used by iSpy).
- **Airtable removed** from the Calendar: Setup → Airtable, its actions, the write-back after saving, the
  `editorial.airtable-sync` job, `modules/editorial/airtable.ts`, `features/calendar/airtable-sync.ts` and their tests.
  Trash no longer writes Airtable tombstones. Columns and tables (`airtable_id`, `calendar_airtable_connections`,
  `calendar_sync_log`) stay, unread. Track Record's Airtable code is unchanged.
- **Bounded reads.** Issue stats (issue page, List chip, What's Working) read only the sends on those issues' own
  (publication, day) keys; Analytics is summed in SQL by day and publication (`brandDailyTotals`); the Send stats list
  reads the newest 5,000 sends at most (with a note) and pages 100 at a time. A registry publication tagged to another
  brand of the same organization never counts for this brand.
- **One number format** (`formatStat`): rates with one decimal, money in whole dollars. Send stats uses the same period
  select as Analytics; a "No issue" send has an **Add issue** link (date and publication filled in) for people who can
  edit. When the brand is neither finance nor health, the pages point to organization Settings → Brands.
- Brain notes for issues no longer carry send numbers (send results reach the Brain from Reporting's `mailings.teach`);
  the agent tool `calendar_get` no longer returns send stats. No promo table is read, so draft promos never count.
- Tests: `modules/editorial/calendar.test.ts` (matching, sums, subjects, rollups), `apps/web/src/features/calendar/send-stats.test.ts`
  (registry links, matching, market rule, other publishers left out, against the database).
