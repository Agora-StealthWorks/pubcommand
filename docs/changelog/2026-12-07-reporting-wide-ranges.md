---
title: Reporting loads long date ranges again
date: 2026-12-07
summary: The Reporting sales page no longer shows "Something went wrong" when you pick a long date range. Big ranges may take a few extra seconds, but they load.
apps: [reporting]
---

The Sales report's reads (the grouped table, totals, filter dropdowns and the "Last captured" line) each run in a
platform transaction. With a wide date range they scanned enough `sales_records` rows to pass Prisma's default
5-second interactive-transaction limit (error P2028, "Transaction already closed"), which failed the whole page.
Those read-only transactions in `features/reporting/queries.ts` now allow 30 seconds.
