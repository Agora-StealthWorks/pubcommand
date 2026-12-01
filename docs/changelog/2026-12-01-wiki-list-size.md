---
title: Wiki: publication list size
date: 2026-12-01
summary: Each publication's wiki page now shows its current list size (subscribers) and the date it was read, from Reporting's daily list size sheet.
apps: [wiki, console]
---

- `pubSizeForSetupRecord` reads the latest `pub_size_snapshots` row by the pub code of the registry publication linked to the Publication Setup record (`ispy_publications.linked_calendar_publication_id`), falling back to the record's own code.
- `reporting_set_sheets` now names the source it saved (it said "history" for the publication size sheet).
