---
title: Reporting: Publication size
date: 2026-12-01
summary: Reporting has a new Publication size page with every publication's list size and its growth over 1 day, 7 days, 30 days and 1 year. Sizes are saved every day from the daily list size sheet, publications use their Publications registry names, and missing ones can be added to the registry in one click.
apps: [console]
---

- New table `pub_size_snapshots` (platform-only RLS) and source `pub_sizes`; job `reporting.pub-sizes` hourly.
- Linked to `ispy_publications` by pub code at read time (no copied names). "Not in the registry" adds a registry publication through `saveRegistryPublication`.
- Console → Publications → publication profile shows the latest List size.
- AI agents: `reporting_set_sheets` and `reporting_status` accept the source `pub_sizes`.
