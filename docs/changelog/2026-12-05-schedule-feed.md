---
title: "Add to Calendar: publishing schedules fill the Calendar"
date: 2026-12-05
summary: "A publishing schedule can now put its issues, updates or livestreams straight on the Calendar (and on synced Outlook or Google calendars). Change the schedule and they move with it, unless someone has already edited them."
apps: [editorial, pubsetup]
---

> **Update (later the same day):** the switch is gone. Every schedule is on the Calendar, and Indefinite is a rolling
> window that never ends. See "Every publishing schedule is on the Calendar, and Calendar setup moved to Settings".

Each schedule (each category of each publication) has an **Add to Calendar** switch, off by default, in both
schedule editors (Settings → Calendar → Publishing schedules and Publication Setup). Stored as `addToCalendar` in the
schedule JSON.

- **Linked items.** With the switch on, each slot from today up to the plan-ahead horizon (Indefinite: only the next
  one; the following one once its date has passed or it was removed) is a `calendar_issues` row: status Planned, the
  schedule's type, the usual writer (linked as its registry guru; the name only when it is no guru), title "<Publication> — <Category>". New columns: `schedule_publication_id` (FK
  to `calendar_publications`), `schedule_category`, `schedule_date` (partial unique index: one live item per slot),
  `schedule_touched_at`, `off_schedule_at`. Migration `20261206190000_schedule_feed`.
- **Following the schedule.** `features/calendar/schedule-feed.ts` runs on every schedule save, when a skip is added or
  undone in the Planner, when a person removes a linked item, and daily (`editorial.schedule-feed`, only for
  publications with the switch on or live linked items). Items nobody has changed move to the new dates, get new
  values or are removed for good (hard delete; only while still untouched, so a person's edit at the same moment
  wins). Registry guru merges, list rewrites, pub code renames and restriction moves between brands are system writes
  and do not mark items touched; a person's content restriction change does. An item a person moved to another date
  leaves its slot, which is filled again; an item with send stats is never moved or deleted. Linked items are left
  out of Needs linking (an unmatched usual writer is fixed on the Publication Setup editor). A database trigger marks an item touched when a person changes anything on
  it; touched items are never moved or removed: off the schedule they are unlinked and flagged "No longer on the
  schedule". A person removing a linked item records a skip (same trigger), so it is not recreated. Runs per
  publication are serialized with an advisory lock; the unique index stops doubles. Restoring a removed item from the
  Trash keeps its link (and drops the skip) while the slot is free, else brings it back unlinked.
- **Planner and views.** Linked items fill their slots like any item; nothing shows twice. The List and Calendar
  views show a **Scheduled** badge (**Off schedule** once unlinked).
- **Outlook/Google.** Linked items sync as individual events through the existing item sync: a move updates the same
  event, a removal deletes it. No recurring series (RRULE): skips, holiday moves and edited items would each need
  exceptions, and per-item events already show exactly what is planned.
- **Agent tools.** `set_publishing_schedule` takes `add_to_calendar` (or `addToCalendar`; left out keeps the switch);
  `calendar_get` returns `schedule` and `offSchedule`, `calendar_list` returns `fromSchedule` and `offSchedule`.
- **Audit.** `pubsetup.publication.schedule_calendar_on` / `_off`; one `calendar.schedule_feed.synced` per
  publication and run with the counts (created, moved, updated, removed, unlinked).
