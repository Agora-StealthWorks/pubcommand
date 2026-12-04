# Calendar

Module id and route stay `editorial` / `/editorial`. One calendar per brand: live events, editorial issues and the brand's promo projects (the promo pipeline). People who see more than one brand can switch the list, calendar, timeline and Promo projects views to **All brands in this organization**.

| | |
| --- | --- |
| Permissions | `editorial.read` (see everything), `editorial.write` (add and edit events, issues and promo projects), `editorial.settings` (Settings → Calendar: promo project stages and the copy platform email; admin access) |
| Tables | `packages/db/prisma/schema/marketing-calendar.prisma` (all per brand) |
| Server code | `apps/web/src/features/calendar/` |
| Pages | `apps/web/src/app/sites/org/[slug]/editorial/**`, public CUB pages in `apps/web/src/app/sites/public/[slug]/cub/**` |

Saves live in `apps/web/src/features/calendar/records.ts` (events, issues, restore from the trash) and
`apps/web/src/features/promo-projects/records.ts` (promo projects): the server actions and the AI agents' calendar
tools both call them, so checks, audit rows (`calendar.<kind>.*`, `promo_project.*`), project history, launch events
and Brain notes are the same for both. `editorial.publish` is declared but nothing in the
Calendar checks it yet.

## AI agents
`apps/web/src/features/agents/calendar-tools.ts`: `calendar_options` (field keys, the brand's stages, statuses,
types, publications, channels, gurus), `calendar_list` (events, issues and promo projects between two dates),
`calendar_get`, `calendar_create`, `calendar_update` (only the fields sent change; `series_scope` single/following for
repeating events), `calendar_move` (reschedule: an event's whole window shifts with its event date; an issue's mail
date; a promo project's launch or targeted date), `calendar_delete` (events and issues to the trash; a promo project is
taken off the Calendar as its page does), `calendar_trash` and `calendar_restore`. Kind `promo` is a **promo project**:
a new one gets a draft promo, the brand's stages come from Settings → Calendar, its publication and gurus must be the
brand's registry publications and the gurus linked to them (unknown names are refused, never created), and new
projects can name copywriters (members). Draft copy is never exposed to agents. Organization agents need
`editorial.read` to read and `editorial.write` to change, in their own organization's brands; platform agents name
the organization and change only with "Can make admin changes".

## Pure logic (unit tested in `calendar.test.ts`)

- `stages.ts`: the three stages (marketing start → event → marketing end), running-list filters, month-grid and timeline placement.
- `recurrence.ts`: cadences and the two edit scopes. A "single" edit never touches the series. A "following" edit copies the shared copy to later occurrences, shifts their dates by the anchor's move, and never copies dates or results. A cadence change re-plans only the occurrences after the anchor.
- `stats.ts`: CSV parsing, column guessing, matching by mail date + publication code with the subject line as the tie-breaker.
- `analytics.ts`: week/month/quarter rollups with weighted rates (sums divided by sums, never averaged percentages).
- `whats-working.ts`: ranks the last 30 days of sends from data; the AI only explains (prompt, schema, normalizer).
- `cub.ts`: four anonymous 0–10 scores, averages, default deadline (2 business days, 3:30 pm Eastern), zip names.
- `brain.ts`: Brain notes (`calendar-issue:<id>`, `calendar-event:<id>`).

## Public CUB links

`/p/cub/r/<token>` (reviewer) and `/p/cub/o/<token>` (owner) on the organization host. Middleware rewrites `/p/*` to `/sites/public/<slug>/*`, outside the signed-in org layout. The organization comes from the host; the 128-bit token is the credential.

## Added in calendar2

- `emails.ts`: CUB email kinds (`cub-request`, `cub-reminder`, `cub-owner-confirm`, `cub-complete`), merge fields, defaults, and `planCubTick`: the reminder goes at 9:05 am ET on the business day before the deadline (skipped when the round started after that moment), "revisions ready" after the deadline. Stamp columns make the `editorial.cub-emails` job (every 15 min) idempotent. Templates and the reviewer group are edited under Setup → Emails; without `RESEND_API_KEY` emails are logged and the UI says email is not set up.
- `options.ts`: per-brand option lists (event stage/type/format, issue status/type, promo stage); defaults until a brand saves its own. Promo pipeline columns.
- `stats.ts`: saved list mappings (label → publication code, empty = ignore) win over guessing.
- `trash.ts`: restore rules. A series is trashed with its live occurrences at one instant and restored with exactly those.
- `recurrence.ts` → `extensionPlan`: the `editorial.series-extend` job keeps open-ended series planned six months ahead, never re-creating deleted occurrences.
- `airtable.ts`: optional two-way sync with a brand's own base (token sealed with `AUTH_SECRET`), field mapping by name, editable-fields-only write-back, pull upsert by record id; conflict rule in `pullDecision` (Postgres wins unless the Airtable record is newer). Job `editorial.airtable-sync` (hourly).
- `tickers.ts`: ticker mentions and price moves from market data (finance brands only; job `editorial.ticker-prices`).
- `editorial.brain-catchup` teaches the brand Brain about issues/events saved outside the calendar forms (Mini-Blog posts, jobs, Airtable pulls), using `brainTaughtAt`.
- (Superseded by calendar3 below.) Promos used to be Promo Analyzer promos (`promo_id`, `calendar_promo_tracks`).

## Switched off for now (calendar3)

`features.ts` holds one flag per feature. Each is `false`; set it to `true` to bring the feature back. Code, tables and data stay in place.

| Flag | What it hides | Also re-add |
| --- | --- | --- |
| `CUB_COLLECTOR_ENABLED` | CUB Collector tab, `/editorial/cub*` pages and file routes, public `/p/cub/*` reviewer/owner pages and routes (404), Setup → Emails (CUB emails only), CUB actions | `editorialCubEmails` in `apps/web/src/jobs/index.ts` |
| `SEND_STATS_ENABLED` | Send stats tab and `/editorial/stats` (404), CSV import and list-mapping actions, the stats box on issue pages, the "Stats" chip in the list | — (no job) |
| `WHATS_WORKING_ENABLED` | What's Working tab and `/editorial/whats-working` (404), its regenerate action | — (never had a job) |
| `EDITORIAL_ANALYTICS_ENABLED` | Analytics tab and `/editorial/analytics` (404) | — |
| `AIRTABLE_SYNC_ENABLED` | Setup → Airtable, Airtable actions, write-back after saving an event or issue | `editorialAirtableSync` in `apps/web/src/jobs/index.ts` |

Nav now: List · Calendar · Timeline · Promos · Tickers (finance brands) · Setup. Brain notes for issues still include send stats already imported; nothing new arrives while send stats are off.

## Old calendar promos (read-only)

`calendar_promos` (and `calendar_promo_activity`, `calendar_promo_editors`) were the Calendar's own promo list before
promo projects. Migration `20261206100000_calendar_settings_projects` moved every live row into a promo project
(below); nothing in the app writes them any more. Old links `/editorial/promos/<calendar promo id>` open the project
it became. The CUB pages still pick from them until CUB moves onto projects.

## List view (calendar3)

`week.ts`: the "This week" strip on `/editorial`: Monday–Friday of the week (`?week=±N`), every event from its event date to its end date, ignoring the list filters, today's column highlighted. Card colors come from `eventTypeColor()` by event type. Below it: quick add, filters (search, events/issues, channel, event type, publication, stage, "Upcoming / active only", "Hide recurring events") and the list rows with publication and stage pills.

## Promo projects

Every promo from idea to launch is a **promo project** (`promo_projects`, one per promo in `promos`). The promo
holds the title, publication and gurus (one record); the project holds the stage, people, dates, links and notes.
Tables, rules and privacy: `docs/DATA-MODEL.md` ("Promo projects, drafts and Copy tools").

- **Promo projects board** `/editorial/promos`: grouped by the publication's type in the registry (Front-end,
  Back-end…, then Other and **Planned re-leads**: format "Re-lead" or a stage starting with "Re-lead"), then the
  **Idea backlog** (projects in the first stage of the list, plus Tabled when "Upcoming only" is off). Search,
  publication filter, "Upcoming only" (on by default: hides closed stages) and sortable columns (pub, stage, launch
  date, promo, copywriter, guru). "est." marks an estimated or targeted-only date. Pure rules in
  `modules/editorial/projects.ts` (unit tested in `projects.test.ts`).
- **New promo project** `/editorial/promos/new`: creates a draft promo (own organization only, never in the Brain)
  and its project in the chosen stage, owned by the person creating it, with copywriters (members with the
  Copywriter role are listed first). Projects started from a copy platform are made by Copy tools when it is sent.
- **Project page** `/editorial/promos/<projectId>`: publication, stage, title and gurus; **Move to** a stage (audited
  `promo_project.stage_changed`, added to the history); the stage stepper; Drafts (placeholder: "Draft copy (coming
  next)"); copy platform versions (open in Copy tools); research projects; launch event, events and issues linked to
  it; history; dates; people (owner, copywriters, shared with; add and remove); **Edit** and **Take this project off
  the Calendar** (soft delete; the promo stays). A project in another brand opens after switching brand
  (`/editorial/open`).
- **Launch event**: one Sales event per project, made once when the project is past the Idea stage, open (or at the
  launch stage) and has a launch or targeted date; while it exists its name and date follow the project; deleting it
  never brings it back (`launch_event_created`). This is how projects show on the list, calendar and timeline.
- Events and issues link to a project with **Promo project** on their forms (`promo_project_id`).
- **Stages per brand** (Settings → Calendar, `editorial.settings` or Settings management): the organization default
  list or a brand's own (`promo_project_stages.brand_id`). Add, rename, reorder, color, choose the launch stage, which
  stage opens the copy, and closed stages. Removing a stage that projects use asks where they go. **Use its own list**
  copies the default for one brand; **Use the organization's stage list again** maps its projects by name and asks
  for any that do not match. Code: `features/promo-projects/stage-settings.ts`.
- **All brands switch**: the `pc_cal_all` cookie (`/editorial/scope?all=1|0`), shown to people who can see more than
  one brand. Each item then shows its brand, and items of another brand open after switching to it
  (`features/calendar/scope.ts`).
- **Switch-over**: migration `20261206100000_calendar_settings_projects` defines and runs
  `promo_projects_from_calendar(org)` for every organization: each live calendar promo becomes one project (its
  Promo Analyzer promo when it had one, else a new promo: live when launched, complete or past its launch date,
  otherwise a draft). Publication from its Publication Setup record's registry publication, gurus from its editors'
  registry gurus, copywriters by exact member name, stage by name (else the first open stage), with anything that did
  not match written into the project's history. Events, issues and CUB rounds get `promo_project_id`. Idempotent;
  test in `packages/db/src/calendar-projects-switch.test.ts`.
- **Console → Promos → Promo projects** (platform admins): every organization's projects, read-only, with a page for
  each. **Big Ideas** inside it is for Super Admins only; each view is in the platform audit log (`copy_ideas.viewed`,
  counts only).
- Permission `editorial.drafts.view_all` (View promo drafts, admin access) lets someone read every project's draft
  copy before it opens at CUB (draft copy comes in the next step).
