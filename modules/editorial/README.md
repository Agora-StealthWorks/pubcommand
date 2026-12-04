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
gurus must match Publication Setup records (unknown names are refused).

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
