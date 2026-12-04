# 2026-12-05 Calendar redo step 3: Settings → Calendar, Promo projects, All brands

## What shipped (one PR, branch `worktree-agent-a2b36569603f17223`)

- Migration `20261206100000_calendar_settings_projects`: stage lists per brand, organization default copy platform
  email, CUB rounds linked to projects, `promo_projects_from_calendar(org)` (the switch-over, run for every
  organization), `editorial.settings` for admin roles.
- Settings → Calendar (stages per brand, copy platform email moved from Copy tools, publishing schedules link).
- Promo projects board, project page, new and edit pages; events and issues link to projects; calendar promo writes
  removed.
- All brands switch for list, calendar, timeline and Promo projects.
- Console → Promos → Promo projects (read-only) and Big Ideas (Super Admin, audited).
- AI agent calendar tools: kind `promo` is a promo project.

## Still open

- Draft copy on the project page (placeholder) and Go Live at the launch stage: step 4.
- Brain teaching for promo projects (the old `calendar-promo:<id>` notes are no longer written).
- CUB pages still pick from the old `calendar_promos` (read-only now); move them onto projects
  (`calendar_cub_rounds.promo_project_id` exists and the switch-over fills it).
- `features/calendar/promos.ts` is kept only for the CUB pages and `promo-links.test.ts`; remove it with the CUB move.

## Lesson

- The real Publication Setup editors table is `pubsetup_editors` (Prisma model `PubEditor`), not `pub_editors`:
  check `@@map` before writing raw SQL in a migration.
- In a worktree-isolated agent, compound shell commands with heredocs or bracketed paths are refused: write files with
  the Write tool or run a Python script saved in the scratchpad.
