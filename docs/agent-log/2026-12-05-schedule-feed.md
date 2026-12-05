# 2026-12-05: Schedule feed (Add to Calendar)

Stephen: "Allow an option to add planned editorial to the feed ... They should be linked. Edits to schedule should
edit issue/event."

## What shipped

Branch `calendar-schedule-feed`, cut from `calendar-schedule-daily-biweekly` (it uses the Indefinite rule, not merged
yet when this was cut).

- `addToCalendar` per schedule; linked `calendar_issues` rows (`schedule_publication_id`, `schedule_category`,
  `schedule_date`, partial unique index), `schedule_touched_at` / `off_schedule_at`.
- Trigger `calendar_issues_schedule_touch`: a person's change marks touched; a person's removal inserts a skip. The
  feed sets `app.schedule_feed = 'on'` so its own writes do not count.
- `features/calendar/schedule-feed.ts` + job `editorial.schedule-feed`; runs on schedule save and skip add/undo.
- Outlook/Google: individual events through the existing item sync. No RRULE (decided: exceptions for skips, holiday
  moves and edited items would duplicate what per-item events already do).

## Open

- The List view does not show a "From the schedule" label yet (the item page and agent tools do).

## Lesson

- Marking "touched" in a trigger catches every write path (forms, agents, quick edits, moves) without touching each
  one; the feed's own writes are told apart with a transaction-local setting.
