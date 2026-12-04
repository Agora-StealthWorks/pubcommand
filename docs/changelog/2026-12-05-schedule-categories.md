---
title: "Issues, updates and livestreams in the Calendar"
date: 2026-12-05
summary: "Everything in the Calendar now has a type: Issue, Update or Livestream. Each publication can have its own schedule for each type, and the Planner shows a box for each one."
apps: [editorial, pubsetup]
---

**Three item types.** `calendar_issues.issue_type` is now the item's category, one of `issue`, `update` or
`livestream` (fixed list in `modules/editorial/categories.ts`; NOT NULL, default `issue`, CHECK
`calendar_issues_issue_type_check`). The brand option list "Issue type" is gone. The type is picked on the issue form,
quick add (Issue / Update / Livestream) and the Planner popup; List, Calendar, Timeline and the issue page show
"Update" or "Livestream" for those items, and the List has a **Type** filter (`itype`). Every writer sets it
(Mini-Blog posts are Issues; the post's medium stays in its notes).

**Three schedules per publication.** `calendar_publications.publishing_schedule` is now
`{"issue": …, "update": …, "livestream": …}` (`PublishingSchedules`, `parseSchedules`, `schedulesWords` in
`modules/editorial/schedule.ts`). Both schedule editors (Settings → Calendar → Publishing schedules and Publication
Setup → the publication → Publishing schedule) show three collapsible parts; each saves alone through
`savePublicationSchedule` with a `category` field (audit `pubsetup.publication.schedule_updated` with `category` in
metadata). The publication's frequency follows the Issue schedule only; the usual writer is set in the Issue part.

**Planner per type.** Slots are computed per type and filled only by items of the same type; planning from a slot
creates that type. Skips (`editorial_schedule_skips`) have a `category` column (default `issue`), unique per
publication, category and date.

**Agent tools.** `get_publishing_schedule` returns `summary` and `schedules` (issue, update, livestream);
`set_publishing_schedule` takes `category` (default `issue`). `calendar_create` / `calendar_update` take `issueType`
(`issue`, `update`, `livestream`) and `calendar_list` filters on it.

**Migration** `20261206160000_schedule_categories`: existing flat schedules became the Issue schedule; existing
`issue_type` values were mapped (update/updates → update, livestream(s), "live stream", "live-stream" → livestream, anything else or
empty → issue); existing skips became Issue skips.
