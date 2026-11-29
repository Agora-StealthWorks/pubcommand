---
title: "Track Record: Google Sheets read every tab by themselves"
date: 2026-11-29
summary: To connect a publication's Google Sheet, just paste its link. Track Record finds every tab with trades on its own, skips summary tabs, and counts a trade once even if it is on several tabs.
apps: [performance]
---

- `GSHEET` sources read the whole spreadsheet: with the shared service account through the Sheets API (`values:batchGet` of every tab, unformatted); otherwise the `.xlsx` export of a link-shared sheet, parsed with ExcelJS (real numbers and dates).
- `readSheetWorkbook` (`modules/performance/record-sheet.ts`): reads each tab with a header row (Symbol + Open date), skips the rest quietly, reads whole-record tabs ("Since Inception", "All trades"…) first and drops a trade already read from another tab (same symbol, dates and return). Period tabs (MTD, YTD, 2025, Q1…) and whole-record tabs go to portfolio "Main"; other tabs use their name.
- A second header row lower in a tab switches the columns for the rows below it (sheets with a trade block and a fills block).
- `track_record_services.sheet_tabs` now holds only per-tab choices (include, portfolio name, in headline); `detected_tabs` (new, migration `20261129220000_track_record_detected_tabs`) records what the last sync found and drives the "Tabs found on the last sync" table. The "Load tab names" button and the required tab list are gone.
