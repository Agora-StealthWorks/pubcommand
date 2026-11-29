---
title: Reporting: Agora daily sales
date: 2026-11-29
summary: The admin console has a new Reporting tab. It saves Agora's daily sales sheet every morning before it refreshes, so no day is lost, and shows sales by creative code or by pub with filters, sorting and a breakdown for each row.
apps: [console]
---

- New console tab **Reporting** (super admins and Ops) with **Sales** and **Sources** (super admins).
- Hourly job `reporting.sales-capture` saves each day the daily sheet shows; a day read again replaces itself, a day that drops off stays saved.
- One-time history import (Jan 2022 – Nov 27 2026) in 25,000-row blocks, re-runnable without double counting.
- Filters: date range, Affiliate, Item code, Creative code, Channel type, Channel, Vendor. Group by Creative code or Pub; rows expand to IRIS Page 1 / Vendor / IRIS link, or to creative codes.
- New platform tables `report_sources`, `sales_captures`, `sales_records` (platform-only RLS). New permissions `platform.reporting.view` and `platform.reporting.manage`.
