---
title: Reporting: history from several sheets
date: 2026-11-29
summary: The Reporting history import now takes several Google Sheets, one link per line, and reads every tab in each. It warns when two tabs cover the same days or a tab looks cut off at 50,000 rows.
apps: [console]
---

- Reporting → Sources: the history takes one link per line (`report_sources.sheet_ids`); the first link saved before stays first.
- Import history lists every tab of every sheet (Sheets API with the service account, else the public htmlview page; a sheet whose tabs cannot be listed is read from its first tab) and imports them in order, 25,000 rows at a time, with per-tab progress (`report_sources.progress`).
- When it ends: overlap warnings (tabs sharing dates) and cut-off warnings (exactly 50,000 rows). Failures are now in the audit log (`reporting.history.failed`).
