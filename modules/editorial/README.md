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

- `emails.ts`: CUB email kinds (`cub-request`, `cub-reminder`, `cub-owner-confirm`, `cub-complete`), merge fields, defaults, and `planCubTick`: the reminder goes at 9:05 am ET on the business day before the deadline (skipped when the round started after that moment), "revisions ready" after the deadline. Stamp columns make the `editorial.cub-emails` job (every 15 min) idempotent. Templates and the reviewer group are edited under Setup → Emails; without `RESEND_API_KEY` emails are logged and the UI says email is not set up.
- `options.ts`: per-brand option lists (event stage/type/format, issue status/type, promo stage); defaults until a brand saves its own. Promo pipeline columns.
- `trash.ts`: restore rules. A series is trashed with its live occurrences at one instant and restored with exactly those.
- `recurrence.ts` → `extensionPlan`: the `editorial.series-extend` job keeps open-ended series planned six months ahead, never re-creating deleted occurrences.
- `tickers.ts`: ticker mentions and price moves from market data (finance brands only; job `editorial.ticker-prices`).
- `editorial.brain-catchup` teaches the brand Brain about issues/events saved outside the calendar forms (Mini-Blog posts, jobs), using `brainTaughtAt`.
- (Superseded by calendar3 below.) Promos used to be Promo Analyzer promos (`promo_id`, `calendar_promo_tracks`).

## Switched off for now (calendar3)

`features.ts` holds one flag per switched-off feature. Set it to `true` to bring the feature back. Code, tables and data stay in place.

| Flag | What it hides | Also re-add |
| --- | --- | --- |
| `CUB_COLLECTOR_ENABLED` | CUB Collector tab, `/editorial/cub*` pages and file routes, public `/p/cub/*` reviewer/owner pages and routes (404), Setup → Emails (CUB emails only), CUB actions | `editorialCubEmails` in `apps/web/src/jobs/index.ts` |

Nav now: List · Calendar · Timeline · Analytics · What's Working · Promos · Planner · Tickers (finance brands) ·
Setup. Analytics and What's Working show only to people who can open Reporting. There is no Send stats tab: its table is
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

## Planner (`/editorial/planner`)

The Planner tab shows the issues each publication is due to send, from its **publishing schedule**, before anyone has
planned them. Slots are computed, never stored, so nothing duplicates `calendar_issues`.

- **Schedules** live on the Publication Setup record (`calendar_publications.publishing_schedule`, edited at Settings →
  Publication Setup → the publication → Publishing schedule; see `modules/pubsetup/README.md`). Kinds: weekdays
  (Mon–Fri), weekly on given days, monthly on the nth (or last) weekday or a day of the month, custom dates, or none.
  Each has a holiday rule (skip, move to the next business day, publish anyway), a send time and time zone (display
  only), how far ahead to plan (weeks), optional start and end dates, notes and a usual writer
  (`schedule_writer_id` → `pubsetup_editors`).
- **Market holidays** are the NYSE full-day closures, computed by rule in `packages/market/src/holidays.ts`
  (`marketHoliday`, `marketHolidays`, `isMarketDay`; one-off closures listed there). "Move to next business day" drops
  the move when that day already has a send (a Mon–Fri letter never gets two issues on the Tuesday after a holiday).
  Moves are worked out on two weeks past the range end before it is cut, so a move across the edge of a range (Good
  Friday into Easter Monday) looks the same whichever week is shown.
- **Matching:** a day's issues for a publication (same publication code and mail date, not deleted) fill that day's
  slots in order; issues beyond the slots show as extra entries (a regular issue and a bonus both show). Status:
  Sent → published, Scheduled → ready, any other status → assigned; a slot with no issue is unplanned. Past open slots
  show "Not planned"; open slots past the publication's plan-ahead window show "Open · later". Issues of publications
  with no schedule still show.
- **Skips:** "Skip this date" in the popup skips in one click: it writes `editorial_schedule_skips` (publication,
  date, who) and the slot shows Skipped with Undo (deletes the row) and **Add reason** (an optional reason typed on the
  skipped cell). Skipping a date that is already skipped (a double click, two people) counts as done. Audit:
  `calendar.schedule_skip.created` / `.updated` (reason) / `.removed` (`editorial_schedule_skip`); Undo calls
  `assertAgentMay("delete", "editorial")`.
- **Plan this issue** opens a popup over the page with date, publication (fixed when opened from a slot), issue type
  (the brand's issue type list), writer (the usual writer first; the server accepts only this brand's editors), topic
  (optional: "Topic TBD" until set) and notes.
  Create issue saves through `createIssueRecord` (status Planned, audit `calendar.issue.created`, Brain note as for any
  issue). "+ Plan an issue" opens it for any publication and date; "+ Another issue" adds a second issue to a day.
- **Live events:** calendar events whose type is Editorial event or contains "fulfil" (Paid fulfillment) show in a
  smaller, green row at the top of each week.
- Filters: 1, 2, 4 or 8 weeks from a Monday (default this week and next), publication, only unplanned, live events on
  or off. Weekends are hidden unless something lands on them. A "Next 7 days" note lists open slots due soon; the
  unplanned count is always shown and the other counts (slots, assigned, ready, published, skipped, extra, live
  events) sit behind a **Summary** toggle.
- For people who can manage Publication Setup, each publication's name links to its schedule editor, and the note
  under the table links to Publication Setup.
- The Planner shows the current brand.

Code: `modules/editorial/schedule.ts` (schedule shape, form parsing, labels, `scheduledDays`, `nextSendDays`),
`modules/editorial/planner.ts` (`buildPlanner`), both unit tested in `schedule.test.ts`;
`apps/web/src/features/calendar/planner.ts` (loader), `planner-actions.ts`, `planner-board.tsx`;
database test `apps/web/src/features/calendar/planner.test.ts`.

## Promo projects (tables only, not in the app yet)

The Calendar's promos are being replaced by **promo projects** (`promo_projects`, one per promo in `promos`),
with draft copy in `promo_drafts`, organization-wide stages in `promo_project_stages`, and the Copy tools records
(`copy_ideas`, `copy_platforms`). The tables, rules and privacy model are in `docs/DATA-MODEL.md`
("Promo projects, drafts and Copy tools"). Permission `editorial.drafts.view_all` (View promo drafts, admin access)
lets someone read every project's draft copy before it opens at CUB. Nothing in the app reads or writes these tables
yet; `calendar_promos` stays the Calendar's promo table until the switch-over moves its rows into projects.

## Calendar sync (Outlook, Google, Apple)

**Calendar → Sync** (`/editorial/sync`, also the **⟳ Sync** button on the Calendar view) puts the Calendar's dates
into other calendars. Anyone with `editorial.read` can use it for the brands they may read.

What is shown: live events on their own days (timed when they have a start time, US Eastern; marketing windows stay in
PubCommand), issues on their mail date (publication code and title; never the body or subject lines), and promo
launch dates (by name only: never copy, drafts or notes). Promos at the Idea stage and closed promos (Complete, Tabled,
Cancelled) are left out. Each item links back to its PubCommand page. Launch dates are read through one adapter,
`features/calendar/sync/launches.ts` (today `calendar_promos`; switch it to promo projects there), and a promo's
launch event is not shown twice.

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
