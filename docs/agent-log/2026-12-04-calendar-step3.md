# 2026-12-04 Calendar redo step 3: Settings → Calendar, Promo projects, All brands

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
- A draft promo's project has no Brain note until Go Live makes the promo live (docs/DATA-MODEL.md: nothing from a
  draft promo reaches the Brain).

## Review fixes (same PR)

All brands limited to readable brands; edits keep unoffered links; switch-over: no live closed/idea promos, no
duplicate promos, NULL writers; stage settings lock and handle deleted projects and races; launch-event hosts from
the registry and audited; CUB on projects; `calendar/promos.ts` removed; Brain note per live project; brand fold drops
a brand's own stages.

## After steps 8 and 9 merged

Merged main (calendar sync #173, Planner #175). `features/calendar/sync/launches.ts` now reads promo projects
(switched-over projects keep their old calendar promo id as UID; links open the project), and project saves call
`syncCalendarsSoon`. UI review: phone cards on the board, the All brands switch in each view's filter bar, Drafts
last on the project page, auto-analyze hidden behind `PROMO_DRAFTS_ENABLED`. After #174: launch-event hosts are
registry guru links.

## Final review round

- Cross-brand item links never prefetch, and `/editorial/open` never switches the brand on a prefetch request.
- One Brain note per real thing: switched-over projects keep `calendar-promo:<id>`; notes of draft promos are
  retired (soft delete), once at boot for the old notes.
- Launch dates leave out every closed stage by flag; `orderBy` before `take`.
- Move to keeps its button (no move on change: keyboard arrows would fire it).
- Plain messages for save races (P2002, P2003); "Use its own list" shows its error.
- Switch-over title match limited to the brand (another brand's match is ambiguous, noted; "already launched" at the
  launch stage); a project in another brand than its calendar promo gets a note. Boot runs the switch-over again for
  calendar promos made during the deploy window.
- `PromoProjectStage.brand` relation declared in the schema.

## Lesson

- A GET route that changes state (a cookie) is fired by `<Link>` prefetch: give such links `prefetch={false}` and
  check the prefetch headers in the route.
- In plpgsql, `text_array || 'literal'` is ambiguous (Postgres reads the literal as an array): cast it,
  `|| 'literal'::text`. Only a test that reaches the line finds it.
- The real Publication Setup editors table is `pubsetup_editors` (Prisma model `PubEditor`), not `pub_editors`:
  check `@@map` before writing raw SQL in a migration.
- In a worktree-isolated agent, compound shell commands with heredocs or bracketed paths are refused: write files with
  the Write tool or run a Python script saved in the scratchpad.
- After merging main with new workspace package exports (`@pubcommand/market/holidays`), run `pnpm install` before
  typecheck, or the new import paths do not resolve.
- Never call an organization-wide routine (a boot step that loops over every organization) from a test: test files
  share the database and run in parallel, so it changes other files' fixtures (it broke three db tests at once).
