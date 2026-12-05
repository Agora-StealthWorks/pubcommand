# 2026-12-05: Every day, every other week, Indefinite plan-ahead

Stephen asked for an everyday schedule (weekends included), bi-weekly, and an "Indefinite" plan-ahead ("just add
one more instance once one is over").

## What shipped

Branch `calendar-schedule-daily-biweekly`.

- Kinds `daily` (holidays default keep) and `biweekly` (weeks of `startsOn`'s Monday +0, +2…; default this week;
  plan ahead 6) in `modules/editorial/schedule.ts`. No migration: kinds live in JSON, no CHECK lists them.
- `aheadWeeks: null` = Indefinite (always the next one): the planner shows only the next open slot (first from today
  not filled or skipped); the loader passes `ahead` items/skips for today … today + `MAX_RANGE_DAYS`.
- Editors, agent tools (`ahead_weeks: "indefinite"`), docs, tutorials, changelog, tests.

## Open

- Indefinite only changes the Planner display; nothing is stored. The coming "add to feed" work (schedule items as
  real calendar items) must follow the same "only the next one" rule.

## Lesson

- "Indefinite" first read as "no horizon"; Stephen meant "rolling, one at a time". Confirm what an open-ended option
  means before building it.
