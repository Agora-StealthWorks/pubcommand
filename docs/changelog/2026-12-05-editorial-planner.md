---
title: "Calendar Planner and publishing schedules"
date: 2026-12-05
summary: "Each publication now has a publishing schedule (for example Monday to Friday, or the 2nd Wednesday of the month). The Calendar's new Planner tab shows every issue those schedules need, so you can see what still has to be planned and plan it in a couple of clicks."
apps: [editorial, pubsetup]
---

- **Publishing schedule** on each Publication Setup record (`calendar_publications.publishing_schedule`,
  `schedule_writer_id`): weekdays, weekly on given days, monthly on the nth weekday or a day of the month, custom
  dates or none; holiday rule (skip, move to the next business day, publish anyway) on the NYSE holiday calendar
  (`packages/market/src/holidays.ts`, computed by rule); send time; how far ahead to plan; start/end; usual writer.
  Edited at Settings → Publication Setup → the publication → Publishing schedule. It replaces the free-text Frequency
  field: `frequency` is now the schedule's plain word, rewritten on save. The migration turned unambiguous text
  ("Daily (M-F)", "Mon–Fri", "Weekly on Tuesday") into schedules and left the rest as text.
- **Calendar → Planner** (`/editorial/planner`): per publication and day, the slots the schedule implies, matched to
  issues by publication code and mail date (unplanned / assigned / ready / published; several issues a day show as
  extra entries), market holidays, skipped dates, and live events (Editorial event / Paid fulfillment) in a smaller row.
  Slots are computed (`modules/editorial/schedule.ts`, `planner.ts`), never stored.
- **Plan this issue** opens a popup and creates a real issue through the calendar's normal save (audit, Brain note).
  **Skip this date** records `editorial_schedule_skips` (with Undo). Migration `20261206140000_editorial_planner`.
