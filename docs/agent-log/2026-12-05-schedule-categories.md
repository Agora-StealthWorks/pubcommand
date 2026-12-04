# 2026-12-05: Schedule categories (Issue, Update, Livestream)

Stephen asked for three categories on the publication schedule: Issue, Update, Livestream.

## What shipped

Branch `calendar-schedule-categories` (PR linked from the session).

- Fixed list `modules/editorial/categories.ts`; `calendar_issues.issue_type` is the category (NOT NULL, default
  `issue`, CHECK). The brand option list `issue.type` is removed.
- `publishing_schedule` is `{issue, update, livestream}`; old flat schedules read as Issue (`parseSchedules`).
  Frequency word follows the Issue schedule only; usual writer is edited in the Issue part.
- Planner slots, matching and skips are per category (`editorial_schedule_skips.category`, unique
  (publication, category, date)).
- Both schedule editors use `ScheduleCategoryEditors` (three `<details>`).
- Agent tools: get/set_publishing_schedule with `category`; calendar tools validate and filter `issueType`.
- Migration `20261206160000_schedule_categories`.

## Open

- Calendar sync shows "Type" in the event text only for updates and livestreams, so existing synced issues are not
  all re-sent. If Stephen wants the type on every event, add it and expect one resync.
- Websites still show the Issue frequency only.

## Lesson

- Postgres truncates index names to 63 characters; Prisma's default name for the new skips unique index was too
  long, so the migration names it `editorial_schedule_skips_calendar_publication_id_category_s_key` (what Prisma
  expects) to keep `migrate diff` clean.
