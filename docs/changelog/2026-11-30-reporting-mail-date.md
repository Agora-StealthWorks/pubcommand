---
title: Reporting: Mail date for each creative code
date: 2026-11-30
summary: The Sales report now shows a Mail date for each creative code: the earliest Monthly mail date in the sheet, which is when the promo code was created. You can sort by it.
apps: [console]
---

- New field Monthly mail date (sheet header "Monthly mail date", matched by name) saved on each row as `sales_records.mail_date`; rows saved before this were filled in from their stored sheet columns.
- Creative code view: a sortable Mail date column (`MIN(mail_date)`); the AI agents' `reporting_sales` returns `mail_date` for creative codes and can sort by `mail`.
