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

- QA round: writer linked as the registry guru; feed writes guarded on `schedule_touched_at IS NULL` (a person's edit
  at the same moment wins); feed removals are hard deletes; Trash restore keeps or clears the link by slot; removing
  a linked item re-runs the feed; per-publication / per-organization error handling; "Scheduled" badge in List and
  Calendar views; `publication_code` not watched by the trigger; guru merges/removals and list rewrites mark
  themselves system writes (`features/calendar/system-write.ts`); Planner skip logic moved to
  `features/calendar/schedule-skips.ts` (testable).

- After #184 (content restrictions) merged: `writeIssueRestrictions` marks a linked item touched in the same
  transaction; restriction moves do not. Second QA round: a person-moved item leaves its slot; items with send stats
  are kept; linked items left out of Needs linking.

## Open

- Nothing known.

## Lesson

- Postgres 16 accepts `ON DELETE SET NULL (cols)` only for columns of the foreign key itself; clearing the other link
  columns took a line in the trigger instead.

- Marking "touched" in a trigger catches every write path (forms, agents, quick edits, moves) without touching each
  one; the feed's own writes are told apart with a transaction-local setting.
