---
title: "Every day, every other week, and always the next one"
date: 2026-12-05
summary: "Publishing schedules can now be Every day (weekends included) or Every other week. Plan this far ahead has a new choice, Indefinite (always the next one), which keeps just the next issue waiting in the Planner."
apps: [editorial, pubsetup]
---

New schedule kinds in `modules/editorial/schedule.ts` (`SCHEDULE_KINDS`), stored in the same JSON
(`calendar_publications.publishing_schedule`, per category); no database change.

- **`daily`, "Every day":** all seven days. Its holiday rule defaults to **Publish anyway** (`keep`); skip and
  move-to-next-business-day still work (a moved send is dropped when the next business day already sends).
  Words: "Every day"; frequency "Daily".
- **`biweekly`, "Every other week":** the chosen weekdays in the weeks of the first week +0, +2, +4…
  (`startsOn`, labelled "First week starting", stored as that week's Monday; this week when left empty; worked out
  with day strings, no time zones; nothing before it). Holiday rules as for weekly; plan ahead defaults to 6 weeks.
  Words: "Every other Tuesday" / "Every other week on Tue, Thu"; frequency "Every other week".
- **Plan this far ahead: Indefinite (always the next one):** stored as `aheadWeeks: null` (old numbers keep
  working). A rolling schedule with no end: the planner shows only its next open slot, the first from today that is
  not filled or skipped; when that one is filled, skipped or its date passes, the next one shows. Nothing is stored;
  the planner loader reads items and skips from today to today + `MAX_RANGE_DAYS` (400 days) so every week shown
  agrees, and the unplanned count includes only that one slot.
- Both schedule editors (Settings → Calendar → Publishing schedules and Publication Setup), in all three category
  parts, have the new choices; the plan-ahead field has an **Indefinite (always the next one)** tick box.
- Agent tool `set_publishing_schedule`: `kind` takes `daily` and `biweekly` (`starts_on` is the first week),
  `ahead_weeks` takes a number or `"indefinite"`; `get_publishing_schedule` returns the new kinds, `aheadWeeks: null`
  for Indefinite and `first_week_starting` for every-other-week schedules.
