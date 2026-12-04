# Calendar

Module id and route stay `editorial` / `/editorial`. One calendar per brand: live events, editorial issues and the Calendar's own promo pipeline.

| | |
| --- | --- |
| Permissions | `editorial.read` (see everything), `editorial.write` (add and edit events, issues and promos) |
| Tables | `packages/db/prisma/schema/marketing-calendar.prisma` (all per brand) |
| Server code | `apps/web/src/features/calendar/` |
| Pages | `apps/web/src/app/sites/org/[slug]/editorial/**`, public CUB pages in `apps/web/src/app/sites/public/[slug]/cub/**` |

Saves live in `apps/web/src/features/calendar/records.ts` (events, issues, promos, restore from the trash): the
server actions and the AI agents' calendar tools both call them, so checks, audit rows (`calendar.<kind>.*`),
promo history, launch events and Brain notes are the same for both. `editorial.publish` is declared but nothing in the
Calendar checks it yet.

## AI agents
`apps/web/src/features/agents/calendar-tools.ts`: `calendar_options` (field keys, the brand's stages, statuses,
types, publications, channels, gurus), `calendar_list` (events, issues and promos between two dates), `calendar_get`,
`calendar_create`, `calendar_update` (only the fields sent change; `series_scope` single/following for repeating
events), `calendar_move` (reschedule: an event's whole window shifts with its event date; an issue's mail date; a
promo's launch or targeted date), `calendar_delete` (events and issues to the trash; promos as the promo page deletes
them), `calendar_trash` and `calendar_restore`. Organization agents need `editorial.read` to read and
`editorial.write` to change, in their own organization's brands; platform agents name the organization and change
only with "Can make admin changes". Stages and statuses must be from the brand's lists, and a promo's publication and
gurus must match Publication Setup records (unknown names are refused). Events take `publication` (a registry
publication: id, pub code or name) and `gurus` (host gurus: registry ids or names, the whole list), with `hosts` for
guest hosts; issues take `guru` (registry id or name), `writer` (only someone who is not a guru) and `list` (a registry
list of the issue's publication: id or name). Registry names must be the organization's own records and are refused
otherwise (an ambiguous name asks for the id); `calendar_options` lists them under `registry` (publications, gurus,
lists). `calendar_get` returns the links with names read from the registry.

## Registry links on events and issues

Events and issues link the **Publications registry** by id (`docs/DATA-MODEL.md` "Calendar events and issues"),
limited to the organization's own records: the publications of its linked publisher(s) in this brand (or with no
brand; `organizationPublications`), the gurus under its publishers or on its publications, and the live lists of the
brand's publications (`features/calendar/registry-links.ts` `loadCalendarRegistry`). Names are read from the records
when shown; nothing keeps a copy.

| Record | Link | Picker |
| --- | --- | --- |
| Event | `calendar_events.publication_id` → `ispy_publications` (optional) | **Publication** |
| Event | `calendar_event_gurus` (event, registry guru, order) | **Hosts** (tick gurus) |
| Event | `calendar_events.hosts` keeps only guest hosts who are not gurus | **Guest hosts** (typed) |
| Issue | `calendar_issues.publication_code` → its Publication Setup record (unchanged); the registry publication is read through `ispy_publications.linked_calendar_publication_id` | **Publication** |
| Issue | `calendar_issues.guru_id` → `ispy_gurus` | **Guru** |
| Issue | `calendar_issues.writer` keeps only a writer who is not a guru | **Writer (if not a guru)** (typed) |
| Issue | `calendar_issues.list_id` → `ispy_lists`, a list of the issue's registry publication | **List** (follows the Publication) |

- Saves (`records.ts`, rules in `registry-links-core.ts`) accept only those records, plus whatever the record already
  links (so a save never drops a link the picker no longer offers). A typed guest host or writer that names exactly one
  of the organization's gurus (name or alias, `normalizeName`) becomes the link and leaves the text. A list that is not
  one of the issue's publication is refused with a message. The issue form's **List** follows its **Publication** in
  the browser (`issue-publication-list.tsx`): only that publication's lists, with short names that leave out the
  publication's name (`shortListNames`), none when the publication has no registry record, and cleared (with a note)
  when the publication changes. A save that changes the publication and still sends the old list clears it. On the
  event form, **Publication** sits in the top block with Name, Stage and Promo. Host gurus go with the edit's series scope (this
  occurrence, or it and the later ones), and new occurrences of a repeating event take the hosts of the latest
  occurrence; the publication travels in the series profile like the other shared fields.
- **Setup → Needs linking** (`/editorial/setup?tab=links`, `needs-linking.ts`): guest host names and typed writers
  nobody has reviewed, and issues whose publication code is none of the brand's Publication Setup publications. The
  tab shows its count, "Needs linking (3)", and is hidden when nothing needs linking. An editor (`editorial.write`)
  types or picks the guru or publication (one shared list per page; possible matches are named, and a single one is
  filled in) and clicks **Link**: the name becomes the link. For names, **Keep as typed** (`links_reviewed_at`) keeps
  them as text; typed text that changes later goes back on the list. For an unknown publication code, **Ignore**
  (`ignored_publication_code`) hides only that row while the issue keeps that code; the issue page still says the code
  is unknown. Nothing there creates a registry record. Audited `calendar.event.links_changed`,
  `calendar.issue.links_changed`, `calendar.<kind>.links_kept`, `calendar.issue.code_ignored`; create and update
  audits carry the publication, guru and list ids when they change.
- Registry upkeep keeps the links: merging gurus, publications (and their twin lists) or lists repoints them
  (`features/ispy/merge.ts`, series profiles too); removing a publication or a guru clears them and Undo puts them back
  (`features/publications/bulk.ts`; Undo gives an issue its guru back only while its typed writer is unchanged);
  removing a list clears issues' `list_id`. Whenever a list moves to another publication or is retired (structure
  repair, affiliate lists) issues keep only a list of their own publication (`issue-lists.ts`), and a Mini-Blog that
  moves to another publication code clears its issues' list.
- Readers show names from the records: list rows and the calendar show host gurus then guest hosts, and the issue's
  guru (else its typed writer); Brain notes, analytics and the AI tools do the same.
- Migration `20261206110000_calendar_registry_links` added the columns and ran `calendar_registry_link_records()`:
  each host name and each issue writer that equals exactly one of the organization's gurus (name or alias, case and
  punctuation ignored, and accents when the database has the unaccent extension; the migration never installs one)
  became a link; the rest stayed as text and is on Needs linking. Test:
  `packages/db/src/calendar-registry-links.test.ts`; pickers, review list, merges and removals:
  `apps/web/src/features/calendar/registry-links.test.ts` and `registry-links-review.test.ts`.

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

## Promos (calendar3)

The Calendar has its own promos (`calendar_promos`, history in `calendar_promo_activity`). Nothing in the Calendar reads Promo Analyzer, and Promo Analyzer reads nothing from the Calendar.

- Fields follow MTARIX: name, type, stage (Setup → Field options → promo stages), format, publication and editors (Publication Setup records, linked by id), copywriters, notes, targeted date, launch date + estimate, copy platform / hotlist page / promo file links. `cub_draft_url`, `copy_platform`, `airtable_id` exist for later and are not used.
- **Publication and editors link by id** (`docs/DATA-MODEL.md`). A promo's publication is `calendar_promos.calendar_publication_id` → the Publication Setup record (`calendar_publications`, ON DELETE SET NULL); its editors are rows in `calendar_promo_editors` (promo, Publication Setup editor `pubsetup_editors`, sort order; organization table with tenant row-level security; a deleted promo or editor removes the row). Pages, the board, the promo pickers on events and issues, the Brain note and the launch event read the code, publication name and editor names from those records when they show them (`features/calendar/promos.ts` `findPromo` / `listPromos`, pure rule `resolvePromoLinks` in `promos.ts`), so renaming a publication or editor in Publication Setup shows everywhere at once. `product` is only a cache of the linked record's code (written on save, used by readers that do not join; another job re-points it when a pub code changes). Without a link, `product` and the names left in `gurus` are legacy text: shown with "(not linked)", kept on save while ticked, never turned into records. A promo's Brain note (`calendar-promo:<id>`) also has a "Publications registry:" line with `registry:publication:<id>`, the Publications registry publication linked to its Setup record (`ispy_publications.linked_calendar_publication_id`, when exactly one), the same key as the Promo Analyzer's notes.
- The create and edit forms pick the publication from the brand's active Publication Setup records and tick editors from its active editors; the server accepts only those ids (or the ones the promo already has, so an archived record or inactive editor is not dropped by a save) (`pickPromoLinks`). Create and edit are audited `calendar.promo.created` / `calendar.promo.updated` (`calendar_promo`, with the publication and editor ids).
- Backfill (migration `20261201270000_calendar_promos_linked`, function `calendar_promos_link_records()`): a promo's `product` links to the one live record of the same organization and brand whose code equals it (trimmed, upper case); no match or more than one leaves it unlinked. Each name in `gurus` links to the one live editor of the same organization and brand with that name (trimmed, any case) and is then removed from `gurus`; unmatched or ambiguous names stay as text. Idempotent; test in `packages/db/src/calendar-promos-linked.test.ts`.
- Pages: `/editorial/promos` (board, quick stage moves), `/editorial/promos/new`, `/editorial/promos/<id>` (details, linked events and issues, history, delete), `/editorial/promos/<id>/edit`.
- Events, issues and CUB rounds link through `calendar_promo_id`. The old `promo_id` columns and `calendar_promo_tracks` are kept but unused.
- `promos.ts`: launch-event rule. Once a promo is past Idea/Tabled/Cancelled/Complete and has a launch (or targeted) date, one "Sales event" is added on that date. It is created once (`launch_event_created`); while it exists its name and date follow the promo; deleting it never brings it back. A CUB round no longer changes a promo's stage: CUB is a stage people pick.
- Brain: `calendar-promo:<id>` note on every save.
- Backfill: the migration defines and runs `calendar_backfill_own_promos()`. For each Promo Analyzer promo the Calendar referenced (a track or an event/issue/CUB `promo_id`) it creates one calendar promo with what the Calendar showed (title, product, gurus, type, stage/launch/writers/notes from the track; no track = the brand's first stage) and sets `calendar_promo_id` on those rows. Analyzer promos never referenced are not copied; deleted ones are copied as deleted (still hidden). Promos that already had an event never get an automatic launch event. Idempotent (`legacy_promo_id`); test in `packages/db/src/calendar-promos.test.ts`.

## List view (calendar3)

`week.ts`: the "This week" strip on `/editorial`: Monday–Friday of the week (`?week=±N`), every event from its event date to its end date, ignoring the list filters, today's column highlighted. Card colors come from `eventTypeColor()` by event type. Below it: quick add, filters (search, events/issues, channel, event type, publication, stage, "Upcoming / active only", "Hide recurring events") and the list rows with publication and stage pills.

## Promo projects (tables only, not in the app yet)

The Calendar's promos are being replaced by **promo projects** (`promo_projects`, one per promo in `promos`),
with draft copy in `promo_drafts`, organization-wide stages in `promo_project_stages`, and the Copy tools records
(`copy_ideas`, `copy_platforms`). The tables, rules and privacy model are in `docs/DATA-MODEL.md`
("Promo projects, drafts and Copy tools"). Permission `editorial.drafts.view_all` (View promo drafts, admin access)
lets someone read every project's draft copy before it opens at CUB. Nothing in the app reads or writes these tables
yet; `calendar_promos` stays the Calendar's promo table until the switch-over moves its rows into projects.
