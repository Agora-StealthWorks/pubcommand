---
title: Reporting: AI agents can manage it
date: 2026-11-29
summary: A super admin's AI agent can now read Agora sales in Reporting and, when it may make admin changes, set the sheet links and column mapping, read the daily sheet, and start, stop or clear the history import.
apps: [console]
---

- New platform MCP tools: `reporting_status`, `reporting_sales` (read); `reporting_set_sheets`, `reporting_read_headers`, `reporting_set_mapping`, `reporting_read_daily_now`, `reporting_history` (start / stop / clear with confirm), behind "Can make admin changes", each with a reason, audited as `agents.admin.reporting.*`.
