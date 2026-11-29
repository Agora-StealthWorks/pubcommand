---
title: Reporting: Clear history
date: 2026-11-29
summary: Staff can now clear the imported sales history in Reporting with one button, to start the history over. Days saved from the daily sheet are kept.
apps: [console]
---

- Reporting → Sources → history: **Clear history** (with a confirm box) deletes the history import's `sales_records` and `sales_captures`, resets `report_sources.progress`/cursor and stops a running import. Audited as `reporting.history.cleared` with counts.
