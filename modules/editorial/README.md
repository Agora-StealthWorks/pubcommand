# Calendar

Module id and route stay `editorial` / `/editorial`. One calendar per brand: live events, editorial issues and the brand's promo projects (the promo pipeline). People who see more than one brand can switch the list, calendar, timeline and Promo projects views to **All brands** (in each view's filter bar).

| | |
| --- | --- |
| Permissions | `editorial.read` (see everything), `editorial.write` (add and edit events, issues and promo projects), `editorial.settings` (Settings → Calendar: promo project stages, the copy platform email, publishing schedules and content restrictions; admin access) |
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
types, content restrictions, publications, channels, gurus), `calendar_list` (events, issues and promo projects between two dates),
`calendar_get`, `calendar_create`, `calendar_update` (only the fields sent change; `series_scope` single/following for
repeating events), `calendar_move` (reschedule: an event's whole window shifts with its event date; an issue's mail
date; a promo project's launch or targeted date), `calendar_delete` (events and issues to the trash; a promo project is
taken off the Calendar as its page does), `calendar_trash` and `calendar_restore`. Kind `promo` is a **promo project**:
a new one gets a draft promo, the brand's stages come from Settings → Calendar, its publication and gurus must be the
brand's registry publications and the gurus linked to them (unknown names are refused, never created), and new
projects can name copywriters (members). `calendar_update` never moves a draft promo into the launch stage: that is
Go Live (`promo_go_live`, below). Draft copy is only read through the promo draft tools
(`features/agents/promo-draft-tools.ts`, organization agents): `promo_drafts_list` (drafts with their last finished
score and the analysis `status`/`error`; only the count when the agent's owner may not read them), `promo_draft_get` (one draft with its copy),
`promo_draft_analyze` (write, `editorial.write`) and `promo_go_live` (write, `editorial.write`). An agent reads drafts
only for the person it works for (`agent.ownerUserId`) under the draft visibility rule below; agents never hold
View promo drafts. Organization agents need
`editorial.read` to read and `editorial.write` to change, in their own organization's brands; platform agents name
the organization and change only with "Can make admin changes". Events take `publication` (a registry
publication: id, pub code or name) and `gurus` (host gurus: registry ids or names, the whole list), with `hosts` for
guest hosts; issues take `guru` (registry id or name), `writer` (only someone who is not a guru) and `list` (a registry
list of the issue's publication: id or name). Registry names must be the organization's own records and are refused
otherwise (an ambiguous name asks for the id); `calendar_options` lists them under `registry` (publications, gurus,
lists). `calendar_get` returns the links with names read from the registry. Issues also take `restrictions` (content
restrictions by name or id from the brand's list, the whole list, `[]` clears; unknown names are refused and never
added) and `issueType` `promo_launch`; `calendar_get` and `calendar_list` return `restrictions`, and `calendar_list`
filters by one (`restriction`).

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
- **Settings → Calendar → Needs linking** (`/settings/calendar?section=links`, `needs-linking.ts`): guest host names and typed writers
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
  guru (else its typed writer); Brain notes, analytics, Calendar sync (`sync/entries.ts`) and the AI tools do the same.
- Migration `20261206110000_calendar_registry_links` added the columns and ran `calendar_registry_link_records()`:
  each host name and each issue writer that equals exactly one of the organization's gurus (name or alias, case and
  punctuation ignored, and accents when the database has the unaccent extension; the migration never installs one)
  became a link; the rest stayed as text and is on Needs linking. Test:
  `packages/db/src/calendar-registry-links.test.ts`; pickers, review list, merges and removals:
  `apps/web/src/features/calendar/registry-links.test.ts` and `registry-links-review.test.ts`.

## Pure logic (unit tested in `calendar.test.ts`)

- `stages.ts`: the three stages (marketing start → event → marketing end), running-list filters, month-grid and timeline placement.
- `recurrence.ts`: cadences and the two edit scopes. A "single" edit never touches the series. A "following" edit copies the shared copy to later occurrences, shifts their dates by the anchor's move, and never copies dates or results. A cadence change re-plans only the occurrences after the anchor.
- `stats.ts`: matches Reporting's mailing sends to issues by mail date + publication, with the subject line (merge tags, case and punctuation ignored) as the tie-breaker; an issue's stats are the sum of its sends.
- `analytics.ts`: week/month/quarter rollups of mailing sends with weighted rates (sums divided by sums, never averaged percentages).
- `whats-working.ts`: ranks the last 30 days of issues by their sends; the AI only explains (prompt, schema, normalizer; AI feature `editorial.whats-working`).
- `cub.ts`: four anonymous 0–10 scores, averages, default deadline (2 business days, 3:30 pm Eastern), zip names.
- `brain.ts`: Brain notes (`calendar-issue:<id>`, `calendar-event:<id>`).

## Public CUB links

`/p/cub/r/<token>` (reviewer) and `/p/cub/o/<token>` (owner) on the organization host. Middleware rewrites `/p/*` to `/sites/public/<slug>/*`, outside the signed-in org layout. The organization comes from the host; the 128-bit token is the credential.

## Added in calendar2

- `emails.ts`: CUB email kinds (`cub-request`, `cub-reminder`, `cub-owner-confirm`, `cub-complete`), merge fields, defaults, and `planCubTick`: the reminder goes at 9:05 am ET on the business day before the deadline (skipped when the round started after that moment), "revisions ready" after the deadline. Stamp columns make the `editorial.cub-emails` job (every 15 min) idempotent. Templates and the reviewer group are edited under Settings → Calendar → Emails; without `RESEND_API_KEY` emails are logged and the UI says email is not set up.
- `options.ts`: per-brand option lists (event stage/type/format, issue status, promo stage; the item type is the fixed list in `categories.ts`); defaults until a brand saves its own. Promo pipeline columns.
- `trash.ts`: restore rules. A series is trashed with its live occurrences at one instant and restored with exactly those.
- `recurrence.ts` → `extensionPlan`: the `editorial.series-extend` job keeps open-ended series planned six months ahead, never re-creating deleted occurrences.
- `tickers.ts`: ticker mentions and price moves from market data (finance brands only; job `editorial.ticker-prices`).
- `editorial.brain-catchup` teaches the brand Brain about issues/events saved outside the calendar forms (Mini-Blog posts, jobs), using `brainTaughtAt`.
- (Superseded by calendar3 below.) Promos used to be Promo Analyzer promos (`promo_id`, `calendar_promo_tracks`).

## Switched off for now (calendar3)

`features.ts` holds one flag per switched-off feature. Set it to `true` to bring the feature back. Code, tables and data stay in place.

| Flag | What it hides | Also re-add |
| --- | --- | --- |
| `PROMO_DRAFTS_ENABLED` (on since step 4) | Settings → Calendar's "Analyze the newest draft automatically" column | `editorialDraftAnalysis` in `apps/web/src/jobs/index.ts` |
| `CUB_COLLECTOR_ENABLED` | CUB Collector tab, `/editorial/cub*` pages and file routes, public `/p/cub/*` reviewer/owner pages and routes (404), Settings → Calendar → Emails (CUB emails only), CUB actions | `editorialCubEmails` in `apps/web/src/jobs/index.ts` |

Nav now: List · Calendar · Timeline · Upcoming editorial · Editorial Calendar (the planner, `/editorial/planner`) ·
Promo projects · Analytics · What's Working · Tickers (finance brands). There is no Setup tab: the Calendar's setup
(publications and channels, needs linking, field options, emails, trash) is in organization **Settings → Calendar**
(below). The header has **+ Event** only: issues, updates and livestreams are planned in the Editorial Calendar
(`/editorial/issues/new` still works for deep links: a promo project's **+ Add its launch send**, agents). Analytics and What's Working show only to people who can open Reporting. There is no Send stats tab: its table is
the **Sends** section of Analytics, and `/editorial/stats` (old links) redirects to Analytics keeping `days`, `from`
and `to` (`analytics.ts` `statsRedirect`).

## Editorial stats: Analytics, What's Working and issue stats (from Reporting's email sends)

- **Source, the only one:** Reporting → Mailings, the email send records (`mailing_sends`, Agora's daily mailing
  sheet, read each morning by `reporting.mailings`). Every editorial stat (issue page box, List chip, Analytics charts
  and totals, the Sends table, What's Working) is read from it through `apps/web/src/features/calendar/send-stats.ts`
  when a page opens. Nothing is imported, copied or stored on Calendar issues, and there is no Calendar-side count.
- **Which sends a brand sees:** only its own publications'. `brandRegistryPublications` maps a send's registry
  publication (`mailing_sends.publication_id`) to a Calendar publication code: first a registry publication linked to
  the brand's Publication Setup record (`ispy_publications.linked_calendar_publication_id`), else one with the same pub
  code tagged to the brand (`linked_brand_id`, or its registry brand), else one of the organization's (itself or its
  publisher) that is tagged to no brand. A publication tagged to another brand of the organization, or owned by another
  publisher, never counts.
- **Matching** (`modules/editorial/stats.ts` `matchSendsToIssues`): mail date + publication; when a publication mails
  more than one issue that day, the subject line decides. An issue mailed to several lists gets all of those sends;
  its stats are their sum, with rates from the counts (opens ÷ mailed, clicks ÷ mailed).
- **Bounded reads:** issue stats (issue page, List chip, What's Working) read only the sends on those issues' own
  (publication, day) keys; Analytics' charts are summed in SQL by day and publication (`brandDailyTotals`); its Sends
  table (`matchedRange` → `loadBrandSends`) is paged in SQL (COUNT plus LIMIT/OFFSET, 100 per page, newest first)
  and matches only that page's (publication, day) keys (all sends and issues of each key, for the tie-breaker). The
  brand's registry publications are looked up once per request and passed to both reads.
- **Access:** Reporting's rules (`send-stats-access.ts` → `reportingAccess()`): the organization has Reporting, the
  person has `reporting.read`, the brand is a finance or health brand (set in organization Settings → Brands). The
  market is locked to the brand's (a health send never shows to a finance brand). Without access the tabs are hidden,
  the pages say why, and the issue page shows no stats box.
- **Where:** the issue page's **Send stats** box (totals plus each matched send, linking to its Reporting send page);
  the List's green chip (open · click) on mailed issues; **Analytics** (one period control for the whole page: last
  30 or 90 days, 6 or 12 months (the default) or 2 years, or a typed `?from=&to=` range of up to two years; charts and
  totals by week, month or quarter, the chart starting at the whole week, month or quarter that holds the period's
  first day while totals keep the exact period; under them the **Sends** table: each send of the period with the issue it matched,
  or "No issue" with an **Add issue** link for people who can edit, 100 per page); **What's Working** (the last 30
  days of issues ranked by their sends, explained by AI, feature id `editorial.whats-working`).
- **Not editorial stats:** the Mini-Blog chip (web views and CTR of an issue's blog post, from the Mini-Blog stat
  engine) and an event's own results fields are a different thing and are not email numbers.
- **Number format** (`analytics.ts` `formatStat`, used everywhere): rates with one decimal (24.8%), money in whole
  dollars ($1,235).
- No promo table is read, so draft promos never count. Brain notes for issues carry no send numbers: send results
  reach the Brain from Reporting (`mailings-teach`). The agent tool `calendar_get` returns no send stats.
- **Tables not read by the Calendar:** `calendar_send_stats`, `calendar_stat_imports` and `calendar_list_mappings`
  (iSpy's assigned lists use the last one). `airtable_id`, `airtable_synced_at`, `calendar_airtable_connections` and
  `calendar_sync_log` are not read either; the Calendar has no Airtable sync. Track Record's Airtable code
  (Performance) is a different feature.

## Old calendar promos (read-only)

`calendar_promos` (and `calendar_promo_activity`, `calendar_promo_editors`) were the Calendar's own promo list before
promo projects. Migration `20261206100000_calendar_settings_projects` moved every live row into a promo project
(below); nothing in the app reads or writes them any more. Old links `/editorial/promos/<calendar promo id>` (and
`/edit`) open the project it became.

## List view (calendar3)

`week.ts`: the "This week" strip on `/editorial` ("Upcoming / Active Events"): Monday–Friday of the week (`?week=±N`),
the **live events** only: every event from its event date to its end date (sales events, promo project launch events
and the rest), plus **Livestream** items (live fulfillment) and **Promo Launch** items (sales sends) on their mail
date. Issues and updates are editorial: they are not in the strip (see Upcoming editorial and the Editorial
Calendar). It ignores the list filters; today's column is highlighted. Event cards are colored by event type
(`eventTypeColor()`); item cards show the publication code chip in its color, the type label and the **Scheduled**
badge for schedule-linked items, and link to the item. A day shows up to `WEEK_DAY_LIMIT` (6) items, then "+N more",
a link to the List filtered to that day's live items (`dayListHref`: `itype=live`, the List's **Live events only**
type filter: events, livestreams and promo launches, `LIVE_FILTER` in `filterFeed`). The header counts every item in the week ("N items").
Below it: quick add (**Event** or **Promo Launch** only; issues, updates and livestreams are planned in the
Editorial Calendar, and the action refuses them), filters (search, what to show — all live events, events only,
livestreams only or promo launches only (`itype`) —, channel, event type, publication, stage, "Upcoming / active only",
"Hide recurring events") and the list rows with publication and stage pills. The List rows are the **live events only**
too (events, promo projects, livestreams and promo launches): issues and updates are never listed there; they are in
Upcoming editorial and the Editorial Calendar.

## Promo projects

Every promo from idea to launch is a **promo project** (`promo_projects`, one per promo in `promos`). The promo
holds the title, publication and gurus (one record); the project holds the stage, people, dates, links and notes.
Tables, rules and privacy: `docs/DATA-MODEL.md` ("Promo projects, drafts and Copy tools").

- **Promo projects board** `/editorial/promos` (a table; on phones one small card per project with title, stage, date
  and publication): grouped by the publication's type in the registry (Front-end,
  Back-end…, then Other and **Planned re-leads**: format "Re-lead" or a stage starting with "Re-lead"), then the
  **Idea backlog** (projects in the first stage of the list, plus Tabled when "Upcoming only" is off). Search,
  publication filter, "Upcoming only" (on by default: hides closed stages) and sortable columns (pub, stage, launch
  date, promo, copywriter, guru). "est." marks an estimated or targeted-only date. Pure rules in
  `modules/editorial/projects.ts` (unit tested in `projects.test.ts`).
- **New promo project** `/editorial/promos/new`: creates a draft promo (own organization only, never in the Brain)
  and its project in the chosen stage, owned by the person creating it, with copywriters (members with the
  Copywriter role are listed first). Projects started from a copy platform are made by Copy tools when it is sent.
- **Project page** `/editorial/promos/<projectId>`: publication, stage, title and gurus; the **Move to** list moves
  the project with its **Move** button (no move on change: keyboard arrows change the list; audited
  `promo_project.stage_changed`, added to the history); the stage stepper; copy platform versions (open in Copy
  tools); research projects; launch
  event, events and issues linked to it; dates; people (owner, copywriters, shared with; add and remove); history.
  **Drafts** comes first (below). On phones Dates and People come before History. **Edit**
  and **Take this project off the Calendar** (soft delete; the promo stays). A project in another brand opens after switching brand
  (`/editorial/open`).
- **Launch event**: one Sales event per project, made once when the project is past the Idea stage, open (or at the
  launch stage) and has a launch or targeted date; while it exists its name, date, publication and host gurus
  follow the project; deleting it never brings it back (`launch_event_created`). Host gurus are registry links
  (`calendar_event_gurus`, set with `setEventGurus`): the promo's gurus, else the gurus linked to its publication in
  the registry; its publication is the promo's registry publication (`calendar_events.publication_id`). Created and changed events are audited (`calendar.event.*`). This is
  how projects show on the list, calendar and timeline.
- **Editing keeps links**: the edit form and the agents always offer the promo's current publication and gurus as
  well as the brand's (`projectLinkOptions`), so a save that changes only a date never drops one.
- **Brain**: one note per project (brand Brain, folder "Marketing Calendar") with the stage, publication, gurus,
  copywriters, dates and notes, written after each change for a project whose promo is live
  (`features/promo-projects/brain.ts`). Its key is the old `calendar-promo:<id>` for a switched-over project (one note
  per real thing), else `promo-project:<id>`. Never draft copy: while the promo is a draft its note is retired (soft
  delete, audited `brain.note.retired`) and it comes back when the promo is live. At boot
  (`features/promo-projects/switch-over.ts`) calendar promos made during the deploy window are switched over, and old
  `calendar-promo:*` notes of draft promos are retired once.
- **CUB Collector**: new rounds link a promo project (`promo_project_id`); the picker lists the brand's projects
  in open stages.
- Events and issues link to a project with **Promo project** on their forms (`promo_project_id`).
- **Stages per brand** (Settings → Calendar, `editorial.settings` or Settings management): the organization default
  list or a brand's own (`promo_project_stages.brand_id`). Add, rename, reorder, color, choose the launch stage, which
  stage opens the copy, and closed stages. Removing a stage that projects use asks where they go. **Use its own list**
  copies the default for one brand; **Use the organization's stage list again** maps its projects by name and asks
  for any that do not match. Projects taken off the Calendar are never asked about: they follow the chosen stage,
  or go to the first stage. Each save locks the list it changes (two saves never interleave) and answers a race with
  a plain message. A project whose promo is not live yet never ends up on the launch stage (only Go Live puts it
  there): a removed stage's projects cannot be sent to the launch stage ("Pick another stage: N projects aren't live
  yet"), a stage cannot become the launch stage while such projects sit on it (the message names them), and switching
  lists puts them on the stage before the launch stage. Code: `features/promo-projects/stage-settings.ts`.
- **Publishing schedules** (Settings → Calendar → Publishing schedules, `#schedules`; same rule as the stages:
  `editorial.settings` or Settings management, org-wide, `canCalendarSettings` in
  `features/promo-projects/settings-context.ts`): for the brand picked in **Settings for**, a table of the brand's live
  publications with the schedule in plain words (`scheduleWords`: "Weekdays", "Tue & Thu", "Monthly on the 2nd
  Wednesday", "No schedule"), send time, holiday rule, plan-ahead weeks and usual writer. **Edit** (or **Set a
  schedule**) opens the schedule editor under its row (`?edit=<publication id>`), the same `ScheduleEditor` as
  Publication Setup, and saves through `savePublicationSchedule` (audit `pubsetup.publication.schedule_updated`), so
  the schedule stays on the publication's Publication Setup record: one Issue, Update and Livestream schedule per publication (the editor shows the three as collapsible parts; the table lists the others under the Issue words) and no
  organization-wide one. A publication of another brand is refused (the save finds it in the picked brand only).
  Save messages show on the publication's row (`?at=<publication id>#sched-<id>`; an error keeps its editor open),
  or at the top of the section, never off-screen at the top of the page. With **Organization default** picked, the
  section asks to pick a brand. The `set_publishing_schedule` agent tool follows the same rule (pubsetup.manage or
  Calendar settings). Code: `features/promo-projects/calendar-access.ts` (`canCalendarSettings`),
  `schedule-settings.ts` (loader), `schedule-settings-actions.ts` (save), `settings-redirect.ts` (`back`).
- **Content restrictions** (Settings → Calendar → Content restrictions, `#restrictions`; same people as the stages and
  schedules, `canCalendarSettings`): per brand, like the Calendar's option lists (with **Organization default** picked
  the section asks to pick a brand). Admins rename an entry, move it up or down, **Remove** it (soft delete: items
  keep it; it is listed under "Removed" with **Bring back**) and add new ones (adding a removed name brings that
  entry back). Names are unique per brand, case ignored. Every change writes an audit row
  (`calendar.restriction.created|renamed|reordered|removed|restored`, target `calendar_content_restriction`). Code:
  `features/promo-projects/restriction-settings-actions.ts`.
- **Calendar setup** (Settings → Calendar sub-tabs, `?section=`; moved from the old Calendar **Setup** tab):
  **General** (the sections above, the default; `canCalendarSettings`), **Publications and channels** (`publications`:
  the brand's publications, managed in Publication Setup, and its channels and rooms), **Needs linking** (`links`,
  shown with its count while anything needs linking), **Dropdown choices** (`options`), **CUB emails** (`emails`, CUB
  Collector only) and **Trash** (`trash`). The sub-tabs are one scrollable row and keep `?brand=`. The setup tabs keep
  the old Setup tab's access: anyone with `editorial.read` for the brand they are in (`calendarPage`, brand-scoped
  members included) sees them, and changes still need `editorial.write` (the actions check it). People without
  Calendar settings see only those tabs; the Settings layout shows its **Calendar** tab to Calendar readers, and the
  sidebar's **Settings** link opens `/settings/calendar` for Calendar writers who have no other Settings page
  (`canCalendarSetup` in `features/promo-projects/calendar-access.ts`). They work on the brand the person is in (not
  the **Settings for** picker), which the page header says. `/editorial/setup?tab=…` redirects to
  the matching section (`features/calendar/setup-sections.ts` `setupRedirect`); the publication logo route stays at
  `/editorial/setup/logo/<id>`. Code: `features/calendar/setup-section.tsx`.
- **All brands switch**: the `pc_cal_all` cookie (`/editorial/scope?all=1|0`). It includes only the brands the
  person may read (`editorial.read` for that brand: brand-scoped roles, brand memberships and exclusions count;
  `features/calendar/brand-scope.ts`) and shows only when more than one remains. Each item then shows its brand, and
  items of another brand open after switching to it (`features/calendar/scope.ts`, `/editorial/open`).
- **Switch-over**: migration `20261206100000_calendar_settings_projects` defines and runs
  `promo_projects_from_calendar(org)` for every organization: each live calendar promo becomes one project. Its
  promo is the Promo Analyzer promo it came from, else the one promo of the same brand with the same title
  (trimmed, any case) and publication (when it has one) that has no project; with several matches, or one in another
  brand, none is linked (noted in the history; "Already launched: pick the matching promo" at the launch stage) and it
  gets a new draft promo. A project placed in another brand than its calendar promo (the promo it came from is there)
  gets a note. The same function runs again at boot for calendar promos made during the deploy window. A new promo is live only when it launched (launched, live or complete,
  the launch stage, or a past launch date in an open stage past Idea); cancelled, tabled and idea promos stay drafts. Publication from its Publication Setup record's registry publication, gurus from its editors'
  registry gurus, copywriters by exact member name, stage by name (else the first open stage), with anything that did
  not match written into the project's history. Events, issues and CUB rounds get `promo_project_id`. Idempotent;
  test in `packages/db/src/calendar-projects-switch.test.ts`.
- **Console → Promos → Promo projects** (platform admins): every organization's projects, read-only, with a page for
  each. **Big Ideas** inside it is for Super Admins only; each view is in the platform audit log (`copy_ideas.viewed`,
  counts only).
- Permission `editorial.drafts.view_all` (View promo drafts, admin access) lets someone read every project's draft
  copy before it opens at CUB.

## Drafts and Go Live

The project page's **Drafts** card (`features/promo-projects/drafts-section.tsx`) holds the copy while the promo is a
draft. Code: `drafts.ts` (uploads, removal, analysis requests and runs), `draft-analysis.ts` (the score),
`go-live.ts`, `draft-access.ts` (who reads drafts), `draft-actions.ts` (server actions), `draft-viewer.ts`.

- **Who reads draft copy**: the project owner, everyone on the project (copywriters, editors, people it is shared
  with), people with **View promo drafts** (`editorial.drafts.view_all`) and platform admins. Once the project reaches
  a stage marked "opens the copy" (default CUB), `copy_opened_at` is stamped and stays, and everyone who can read the
  Calendar reads the drafts. Every reader applies the rule on the server: the project page, the draft page, the file
  download route, the agent tools and the console. Everyone else sees the number of drafts and "🔒 Copy opens to the
  team at CUB." Only people who may read the drafts upload, remove, analyze or launch (with `editorial.write`):
  someone who may not read them can still move the project between the other stages, but the launch stage is left
  out of their **Move to** list and refused on the server (actions and agent tools alike) while the promo is a draft.
  Draft text, notes, scores and analyses stay out of everything others read: the project history says only "Draft 2
  was analyzed", the audit log keeps no score, usage capture skips `promo_draft` and `promo_draft_file` targets
  (`SNAPSHOT_SKIP_TARGETS`), and the AI calls log keeps only the numbers (feature `promo-drafts.reader`, no copy).
- **Upload** (+ Upload draft): a Word (.docx) or PDF file (its text is read; a scanned PDF is refused) or pasted
  copy, with an optional "what changed" note. Drafts are numbered Draft 1, 2… (never reused after a removal) with who
  uploaded them and when. The file is kept in `promo_draft_files` (bytes, like the other apps' uploads) and downloads
  from `/editorial/promos/<id>/drafts/<draftId>/file`. **Open** shows the draft page (copy, analysis, download).
  **Remove a draft** is a soft delete (`assertAgentMay("delete", "editorial")`); the draft that went live stays.
  Audited `promo_draft.created`, `promo_draft.deleted`; each also goes into the project history.
- **Analyze newest draft** (shown while the newest draft has no score), **Analyze** on an older draft not yet
  analyzed, and **Analyze again** on a draft's own page (each run is six reader calls): the Promo Analyzer's own model reads the cleaned draft (its
  blind readers, two runs each of the full reading, second reading and opening, no web search) and `scorePromo`
  scores the copy alone. The card shows the copy score out of 100 (its percentile among training promos of the same
  type: green from 75, amber from 50), group scores out of 10 (Big idea, Lead, Proof, Close, Flow) and, on the draft
  page, what works, what to work on and the parts of the score. Each draft shows the change since the previous
  analyzed draft (score and the factors that moved). The run starts after the click and takes a few minutes; the
  card refreshes while it runs; the last score stays shown while a new run waits or runs, and after it fails. Results are stored only on the draft (`promo_drafts.analysis`, `score`): never
  `promo_readings`, predictions, `promo_versions` or the Brain. AI usage is logged as `promo_draft.analyze.*`; the calls run
  under the AI feature `promo-drafts.reader` (the Promo Model's readers, locked to their model, no copy kept).
  Questions where more is worse (hype, boring, confusing or unbelievable passages) count as 1 − level in the group
  scores and in "better / worse". Audited `promo_draft.analysis_requested`, `promo_draft.analyzed`.
- **Per-stage auto-analysis**: a stage with "Analyze the newest draft automatically" (Settings → Calendar) queues the
  newest draft when a project enters it, once (a draft already analyzed, queued or running is left alone), without
  holding up the move. The job `editorial.draft-analysis` (every 5 minutes) runs anything still queued and retries a
  run a restart interrupted once.
- **Go Live** ("Go Live…" on the card, pick the draft) or moving the project to the **launch stage** (the newest
  draft): in one transaction the promo becomes `live` with the default visibility (no longer `draft`), the draft
  becomes its live primary `promo_versions` row (the fields the Promo Analyzer's primary version gets) and the
  promo's copy, input type and file; an uploaded file becomes its source file; the project records `live_draft_id`,
  `launched_at`, `launched_by_id`, opens the copy (`copy_opened_at`) and moves to the launch stage (only from the
  stage the person saw; an uploaded file is copied inside the database). If the chosen draft is removed while Go
  Live runs, Go Live is refused ("Draft N was just removed") and nothing changes. The promo is queued for the Promo
  Analyzer's own analysis, as an upload is (`runPromoAnalysis` after the response: review, Promo Model score and
  Brain). The launch event stays on the calendar, the Brain learns the project (`teachProject`), and it is audited (`promo.went_live`, `promo_version.created`,
  `promo_draft.published`, `promo_project.launched`). Refused with a plain message when the project has no draft, and
  for people who may not read the drafts. A new project never starts in the launch stage. Moving out of the launch
  stage keeps the promo live and says so (notice and history: "the promo stays live").
- **Console → Promo projects → a project** lists its drafts with their copy for platform admins.

## Upcoming editorial (`/editorial/upcoming`)

A plain list of the editorial items (issues, updates and livestreams, scheduled or not) for the next 6 months (`loadUpcomingIssues`: issues only, no events or stats), grouped by day
(`modules/editorial/upcoming.ts`). Each row: publication code chip, type label (not for a plain issue), title (opens
the item), status pill, writer and the **Scheduled** badge. Filters: the **All brands** switch, a brand picker when All brands is
on, and **Type** (`itype`). Promo launches are left out (they are sales sends, on the List). The List shows only live
events (events, promo projects, livestreams and promo launches), never issues or updates.

## Editorial Calendar (the planner, `/editorial/planner`)

The Editorial Calendar tab (called the Planner before; the route is unchanged) shows the issues each publication is
due to send, from its **publishing schedule**, and is where issues, updates and livestreams are created. Open slots
are computed, never stored; every slot up to the plan-ahead horizon is also on the Calendar as a linked item (the
schedule feed, below), which fills it.

- **Item types:** every calendar issue has one of four types, the fixed list in `modules/editorial/categories.ts`:
  **Issue** (`issue`, the default), **Update** (`update`), **Livestream** (`livestream`) and **Promo Launch**
  (`promo_launch`). `calendar_issues.issue_type` holds the key (NOT NULL, default `issue`, CHECK). Issue, Update and
  Livestream are the **schedule categories** (`ITEM_CATEGORIES`): each can have a publishing schedule and fills its
  Editorial Calendar slots. Promo Launch is an item type only (`ITEM_TYPES`): it has no schedule and never fills a slot (the
  Editorial Calendar leaves it out). The Type picker is on the issue form (all four), quick add (Promo Launch) and the Editorial Calendar popup (the
  three categories); List, Calendar, Timeline and the issue page show the label, and the List has a **Type** filter
  (`itype`). A new issue made for a promo project starts as a Promo Launch: the promo project page's
  **+ Add its launch send** opens New issue with the project linked, the launch date and the type set, and an agent
  that creates an issue with `promo` and no `issueType` gets `promo_launch`. (A promo project's own launch on the
  calendar is its launch **event**, `promo_projects.launch_event_id`; that is unchanged.)
- **Content restrictions:** who an item's content is for. Each brand has its own editable list
  (`calendar_content_restrictions`, Settings → Calendar → **Content restrictions**; every brand starts with
  **Unlimited** and **Pro**: seeded by the migration and wherever a brand is made, `seedContentRestrictions` in
  `@pubcommand/db`; a brand with no list at all is seeded on first read as a fallback, with a
  `calendar.restriction.seeded` audit row). When items change brand their restrictions follow by name
  (`features/calendar/restriction-moves.ts`): a Publication Setup record move re-points its items' links to the target
  brand's entry of the same name (made when missing), and folding a brand into another merges each entry onto the
  kept brand's entry of the same name or moves it there, so a fold is never blocked by the list. An item can have
  several (`calendar_issue_restrictions`, by id; both Unlimited and Pro means "Unlimited and Pro"). Pick them with the
  **Content restriction** tick boxes next to Type on the issue form and in quick add; the issue page and the List
  show them as small labels, and the List has a **content restriction** filter (`restr`, by name, so it works across
  brands). Removing an entry is a soft delete: items that have it keep it (the form shows it as removed and keeps it
  ticked), but it is no longer offered. Renaming changes the label everywhere, since names are read from the list.
  Code: `features/calendar/restrictions.ts`, `modules/editorial/restrictions.ts`,
  `features/promo-projects/restriction-settings-actions.ts`.
- **Schedules** live on the Publication Setup record (`calendar_publications.publishing_schedule`, edited at Settings →
  Calendar → Publishing schedules, or Settings → Publication Setup → the publication → Publishing schedule; see
  `modules/pubsetup/README.md`). A publication has one schedule per type, stored as
  `{"issue": …, "update": …, "livestream": …}` (`PublishingSchedules`, `parseSchedules`; an old flat schedule reads as
  the Issue one). Both editors show three collapsible parts (Issue open; the others say "Not scheduled" until set).
  The publication's frequency word follows the Issue schedule only; the usual writer is set in the Issue part.
  Kinds: weekdays
  (Mon–Fri), every day (all seven days, weekends included; "Publish anyway" on holidays by default), weekly on given
  days, every other week on given days (weeks of the first week +0, +2, +4…: `startsOn`, "First week starting",
  stored as that week's Monday, this week when left empty; nothing before it; 6 weeks ahead by default), monthly on the nth (or last) weekday or a day of the month, custom dates, or none.
  Each has a holiday rule (skip, move to the next business day, publish anyway), a send time and time zone (display
  only), how far ahead to plan (1–26 weeks, or **Indefinite (keeps going, always N ahead)**: stored as
  `aheadWeeks: null`, a rolling window that never ends: `ROLLING_WINDOW` / `horizonEnd` in `schedule.ts` reach 2 weeks
  ahead for every day and weekdays, 6 weeks for weekly and every other week, 3 months for monthly, 6 months for set
  dates; as each date passes one more comes in at the far end, and slots past the window show as "Open · later" like
  any plan-ahead horizon), optional start and end dates, notes and a usual writer
  (`schedule_writer_id` → `pubsetup_editors`).
- **Market holidays** are the NYSE full-day closures, computed by rule in `packages/market/src/holidays.ts`
  (`marketHoliday`, `marketHolidays`, `isMarketDay`; one-off closures listed there). "Move to next business day" drops
  the move when that day already has a send (a Mon–Fri letter never gets two issues on the Tuesday after a holiday).
  Moves are worked out on two weeks past the range end before it is cut, so a move across the edge of a range (Good
  Friday into Easter Monday) looks the same whichever week is shown.
- **Matching:** slots are per type: an Issue slot is filled only by an issue of type Issue, an Update slot only by an
  update, a Livestream slot only by a livestream. A day's items of one type for a publication (same publication code,
  mail date and type, not deleted) fill that day's slots of that type in order; issues beyond the slots show as extra entries (a regular issue and a bonus both show). Status:
  Sent → published, Scheduled → ready, any other status → assigned; a slot with no issue is unplanned, and so is an item the schedule feed put there that nobody touched yet (`schedule_publication_id` set, `schedule_touched_at` null: `fromScheduleUntouched`, `slotStatusOf`), shown as a dashed **Unplanned** card and counted as open. Past open slots
  show "Not planned"; open slots past the publication's plan-ahead window show "Open · later". Issues of publications
  with no schedule still show.
- **Schedule feed (every schedule is on the Calendar):** there is no switch. Every schedule with slots (each
  category of each publication; a stored `addToCalendar` from the old opt-in is ignored) puts its slots on the
  Calendar as real calendar items
  (`calendar_issues`, status Planned, the schedule's type, the usual writer linked as its registry guru (the name is
  kept only when the writer is no guru), title "<Publication> — <Category>")
  linked to the slot (`schedule_publication_id`, `schedule_category`, `schedule_date`; one live item per slot), up to
  the plan-ahead weeks, or for Indefinite its rolling window (topped up every day).
  `features/calendar/schedule-feed.ts` (`syncScheduleFeed`) runs on every schedule save, when a skip is added or
  undone, when a person removes a linked item, every day (job `editorial.schedule-feed`, 04:23, for publications
  with a schedule or live linked items) and once on every boot (`instrumentation.ts`, `syncScheduleFeedForAll`,
  fire-and-forget and logged, so a deploy fills every schedule at once). One publication or organization failing is
  logged and the rest still run; removing a schedule removes its untouched items. From today on, items nobody has changed move to the new dates, take new values (title, writer,
  code) or are removed for good (a hard delete: they never were a person's; the synced Outlook/Google event goes
  too); items a person changed
  (`schedule_touched_at`, set by a database trigger) are never moved or removed: off the schedule they are unlinked
  and shown as **No longer on the schedule** (`off_schedule_at`). Removing a linked item records a skip (same
  trigger), so it is not created again. Restoring it from the Trash keeps the link and deletes that skip while its
  slot is free; when the schedule has put another item there it comes back unlinked. System rewrites (registry guru
  merges and removals, list rewrites, pub code renames, restrictions moved with a brand fold or record move) never
  count as a person's change; a person changing an item's content restrictions does. An item a person moved to another
  date leaves its slot (off schedule) and the slot is filled again. An item with send stats is kept like an edited one
  (never moved or deleted: its stats would go with it). Linked items are left out of **Needs linking**: when the usual
  writer is no registry guru, link the editor to its guru in Publication Setup. Slots filled by an item added by hand, or skipped, get no item. Runs per
  publication are serialized (advisory lock). Audit: one `calendar.schedule_feed.synced` per publication and run with the counts (created, moved, updated, removed,
  unlinked). Linked items fill their Editorial Calendar slots like any item, show a **Scheduled** badge in the List and Calendar
  views (**Off schedule** once unlinked) and **From the schedule** on the item page, and
  sync to Outlook/Google as individual events through the item sync (a move updates the same event; a removal
  deletes it). There is no recurring series (RRULE): skips, holiday moves and edited items make per-item events the
  exact picture.
- **Skips:** "Skip this date" in the popup skips in one click: it writes `editorial_schedule_skips` (publication,
  type (`category`, default `issue`), date, who; unique per publication, type and date) and the slot shows Skipped with Undo (deletes the row) and **Add reason** (an optional reason typed on the
  skipped cell). Skipping a date that is already skipped (a double click, two people) counts as done. Audit:
  `calendar.schedule_skip.created` / `.updated` (reason) / `.removed` (`editorial_schedule_skip`); Undo calls
  `assertAgentMay("delete", "editorial")`.
- **Plan this issue** opens a popup over the page with date, publication (fixed when opened from a slot), type
  (Issue, Update or Livestream; fixed to the slot's type when opened from a slot), writer (the usual writer first; the server accepts only this brand's editors), topic
  (optional: "Topic TBD" until set) and notes.
  Create issue saves through `createIssueRecord` (status Planned, audit `calendar.issue.created`, Brain note as for any
  issue). "+ Plan an item" opens it for any publication, date and type; "+ Another item" adds a second item to a day (its type starts as the day's last item's type).
- **Live events:** calendar events whose type is Editorial event or contains "fulfil" (Paid fulfillment) show in a
  smaller, green row at the top of each week.
- Filters: 1, 2, 4 or 8 weeks from a Monday (default this week and next), publication, only unplanned, live events on
  or off. Weekends are hidden unless something lands on them. A "Next 7 days" note lists open slots due soon; the
  unplanned count is always shown and the other counts (slots, assigned, ready, published, skipped, extra, live
  events) sit behind a **Summary** toggle.
- For people who can change Calendar settings (`canCalendarSettings`: `editorial.settings` or Settings management),
  each publication's name opens its schedule in Settings → Calendar → Publishing schedules
  (`/settings/calendar?brand=<id>&edit=<publication id>`), and the "no schedule yet" note and the note under the
  table link to that section (`/settings/calendar?brand=<id>#schedules`). Otherwise Publication Setup managers
  (`pubsetup.manage`, including people limited to one brand) get the same links to the publication's own schedule
  page in Publication Setup.
- The Editorial Calendar shows the current brand.

Code: `modules/editorial/schedule.ts` (schedule shape, form parsing, labels, `scheduledDays`, `nextSendDays`),
`modules/editorial/planner.ts` (`buildPlanner`), both unit tested in `schedule.test.ts`;
`apps/web/src/features/calendar/planner.ts` (loader), `planner-actions.ts`, `planner-board.tsx`;
database test `apps/web/src/features/calendar/planner.test.ts`.

## Calendar sync (Outlook, Google, Apple)

**Calendar → Sync** (`/editorial/sync`, also the **⟳ Sync** button on the Calendar view) puts the Calendar's dates
into other calendars. Anyone with `editorial.read` can use it for the brands they may read.

What is shown: live events on their own days (timed when they have a start time, US Eastern; marketing windows stay in
PubCommand), issues on their mail date (publication code and title; never the body or subject lines), and promo
promo launch dates from promo projects (the promo's title and its registry publication's code only: never copy,
drafts or notes; the launch date, else the targeted date marked "est."). Projects at the Idea stage (the first of the
brand's list), in any closed stage (Complete, Tabled, Cancelled, a closed launch stage; by the stage's flags, so a
renamed stage changes nothing) and projects taken off the Calendar are left out. Each item links back to its PubCommand page. Launch dates are read through one adapter,
`features/calendar/sync/launches.ts`; a project made by the switch-over keeps its old calendar promo's id as its UID,
so feeds and synced calendars do not duplicate it, and a project's launch event is not shown twice. Saving, moving or
removing a promo project also asks synced calendars to update.

- **Subscribe link (any calendar app).** The **⟳ Sync** panel makes the link on the spot for the current brand: one
  click shows **Copy**, **Open in Apple Calendar or Outlook** and **Add to Google Calendar**. Someone who sees more than
  one brand can press **Change** to make it for **All brands I can see** instead; someone who sees one brand gets no
  choice. One link per person per choice: making a link when one exists for that choice (the button then says
  **Make a new link**) turns the old one off (audited). The link is
  `https://<org host>/api/calendar/feed/<token>.ics` (no session; the token is the key). The token is 32 random bytes;
  only its SHA-256 hash is stored (`calendar_feed_tokens`), so the link is shown once. **Turn off** stops it at once.
  Each request re-checks the owner's access and brands (also when the feed comes from the cache). Rendered feeds are
  cached up to five minutes per link, so a date change can take that long to reach the feed (and calendar apps only
  refresh every few hours anyway). Each link is limited to 20 requests a minute, and each address to 30 unknown or
  malformed links a minute; a malformed address or another organization's link gets a 404. RFC 5545: escaped text,
  lines folded at 75 octets, a stable UID per item (`event-<id>@calendar.pubcommand`), all-day items as DATE values,
  timed ones in `America/New_York` with a VTIMEZONE.
- **Direct sync (recommended where set up).** Connect a Microsoft 365 or Google account once, pick a calendar it can
  write to (a shared team calendar works well) and the brands (or all brands). The connect buttons appear only for
  providers the platform has set up (DEPLOY.md); everyday staff see nothing for the others, admins see a one-line
  note. Sign-in is OAuth with PKCE (S256): **Connect** signs a state (organization, person, nonce, 15 minutes) and puts
  the nonce, the PKCE verifier and the redirect address in a short-lived httpOnly cookie sent only to
  `/api/calendar/sync/callback`. The callback requires that cookie to match the state (then clears it; a nonce works
  once) and the signed-in person to be the one who started, always. Without a shared cookie domain (local
  development) the provider returns to the host that started, so the session is there.
  Every save in `records.ts` marks the organization's connections as wanting a run (`sync_requested_at`) and, after
  the response, runs at most two of them (the saver's own first); the `editorial.calendar-sync` job runs every minute
  for the rest and re-checks each connection every 15 minutes (changes made elsewhere). Due connections are picked in
  SQL (asked for since the last run, never run, or not checked for 15 minutes; not backing off), least recently
  synced first (index on `status, last_synced_at`). A run compares what should be there (30 days back to about 13
  months ahead) with `calendar_sync_items` (item key → remote event id + content hash): new items are created, changed
  ones updated in place (re-created if someone deleted them remotely), removed or deleted ones deleted remotely; items
  that only dropped out of the window stay. At most 150 changes per run, nearest dates first, four minutes at most.
  Creates carry a stable key (Google: the event id; Microsoft: `transactionId`), so a repeated create never makes a
  second event. A run holds a claim (`sync_started_at`, stale after 10 minutes) and writes each item only while the
  connection is still active on the same calendar: a **Pause** or a calendar change during a run stops it, and the run
  never writes the status back (only **Connect again**). Errors back off: `retry_after` doubles from one minute to an
  hour, or follows the provider's Retry-After on 429 and 5xx; saves and **Sync now** wait it out. Rights are re-checked
  every run against the person who connected it; if that person is no longer a member, the connection is paused with
  a note saying why. Tokens are encrypted with `AUTH_SECRET` (`@pubcommand/auth` `encryptSecret`, purpose
  `calendar-sync-token`). A revoked or expired grant marks the connection **Connect again**; connecting the same
  account again keeps a paused connection paused.
  **Only the person who connected an account** can list its calendars, pick the calendar and brands, or press
  **Sync now**: PubCommand never calls Microsoft or Google with someone else's sign-in. Organization admins
  (`settings.manage`) see everyone's connections and may only **Pause** / **Resume** or **Disconnect** them.
  **Disconnect** revokes the Google grant (Microsoft has no per-app revoke), deletes the tokens and the item map;
  dates already sent stay in that calendar.
- **People who leave.** Removing a member (Console) deletes their connections in that organization and turns off
  their links there; deleting an account does so everywhere. Google grants are revoked after the transaction
  (`dropCalendarAccess` in `@pubcommand/db`, `revokeCalendarGrants`).

Audit: `calendar.feed.created` / `revoked` (`calendar_feed_token`), `calendar.sync.connected` / `reconnected` /
`updated` / `paused` / `resumed` / `disconnected` (`calendar_sync_connection`; "member left" when a person was
removed). Pure logic and tests: `modules/editorial/sync.ts`, `sync-providers.ts`, `sync.test.ts`; database test
`features/calendar/sync/sync.test.ts`; OAuth cookie `features/calendar/sync/oauth.ts`.
