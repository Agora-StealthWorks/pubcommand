---
title: Reporting: Mail date reads the sheet's Month(Promo Mail Date)
date: 2026-12-01
summary: The Mail date on the Sales report now comes from the sheets' Month(Promo Mail Date) column and shows the month each creative code was first mailed, like Dec 2021. Sales already imported are filled in automatically.
apps: [console]
---

- `Month(Promo Mail Date)` is matched by name; values like "Dec 2021", "2021-12" or "12/2021" are saved as the 1st of the month and shown as a month.
- Job `reporting.mail-date-backfill` (every 10 minutes, 50,000 rows a batch) copies the month from older rows' unmapped columns into `sales_records.mail_date`.
