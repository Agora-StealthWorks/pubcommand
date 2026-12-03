# Reporting (admin console)

Reporting is a tab in the admin console (`admin.<root>/reporting`) for PubCommand's own reports. It holds **Agora sales** (every day's sales from Agora's sales sheet) and **Mailings** (Agora's results for every email send), kept in PubCommand's own database so they can be filtered, sorted and kept for good.

## Who can use it

- **Sales** and **Mailings** (read the reports): super admins and Ops staff (`platform.reporting.view`).
- **Sources** (which sheets feed Reporting, column mapping, history import): super admins only (`platform.reporting.manage`).
- Organizations never see these console pages or Sources. They see the reports in the **Reporting** app (`modules/reporting/README.md`): Sales shows every organization's sales, like the console; Pub Size starts on the organization's own publications (rows whose pub code belongs to a registry publication of a publisher, or publication, linked to it) with an **All** toggle. The tables have no organization and row-level security only lets server code read them. The Promo Analyzer shows organizations per-promo aggregates computed on the server (below, "Promo results from Reporting").

## Where the data comes from

Two Google Sheets, set on Reporting → Sources:

- **Daily sales sheet.** Agora wipes it every morning; then it holds only yesterday's sales. PubCommand reads it every hour at :30 (Eastern time; so 7:30 AM, after the morning refresh, is a read) and saves every day it sees, so the morning wipe cannot erase anything.
  - Reading the same day again (a correction during the day) **replaces** that day's saved rows. It never adds to them.
  - Days that drop off the sheet are never touched again.
  - An empty sheet (mid-refresh) and an unchanged sheet change nothing. Saving a new column mapping reads the sheet again and replaces its day with the new mapping. A sheet that was already saved once is never saved again under a new date (for example after a mapping change).
  - Rows more than 7 days old on the daily sheet are not saved (counted in the read's note), so a stray old row cannot replace a whole saved day.
  - Two reads at the same moment (the hourly job and **Read now**) cannot both save: the second one waits and then skips.
  - If the sheet has no date column, rows are saved as yesterday (Eastern time).
  - Each read that saved rows keeps a compressed copy of the sheet's cells, so a day can be checked or replayed later.
  - If yesterday has still not been saved by 11 AM Eastern time, the Sources page shows a warning.
- **Sales history sheets** (Jan 1 2022 – Nov 27 2026). Agora's reporting tool exports at most 50,000 rows (about 3–4 months of sales), so the history comes as several Google Sheets: paste their links on Sources, **one per line**.
  - **Import history** reads every sheet listed, and every tab in each, one after another, 25,000 rows at a time. Type a tab name to read only that tab of each sheet. Blank rows are skipped; a tab ends at the first block with no data.
  - Tabs are listed with the service account, or from the sheet's public page when it is shared "anyone with the link". If a sheet's tabs cannot be listed, its first tab is read and the table says so.
  - A job carries the import on every 5 minutes until every tab is done, so it survives restarts. Running it again removes the earlier history import first, so nothing is counted twice. Days the daily sheet saved are skipped (the daily sheet wins).
  - Sources shows each sheet and tab with its dates, rows and state. When the import ends it flags **overlaps** (two tabs with sales on the same days: if they are the same sales they are counted twice) and tabs with **exactly 50,000 rows** (probably cut off by the export limit). Fix the sheet and run the import again.
  - **Clear history** (tick the box first) removes everything the history import saved and resets its progress; days saved from the daily sheet stay. It also stops an import that is running.

PubCommand reads the sheets with the Google service account saved in Admin → Track Record (share both sheets with its email as Viewer). Without one, a sheet must be shared "anyone with the link can view"; the first tab is then read as its plain CSV export, and a named tab through Google's query CSV, which can blank cells in columns that mix numbers and text. The sheet links are pasted on Sources (they are not kept in the code).

## Column mapping

Columns are matched by header name, so they can move around in the sheet. **Read column headers** loads the header row and matches what it can (Date or Day(Transaction Date), Affiliate, Item Code, Item, Creative Code, Channel Type, Channel, Vendor, Channel Category, Pub Type, IRIS Page 1, IRIS Link or IRIS Promotion Link, Orders, Sales…). Staff can change any match; "(not in sheet)" stays unmatched on purpose. Creative code, Orders and Batch revenue are required (and Sale date for the history sheet). Columns that are not mapped are still kept with each row.

Amounts are saved in US dollars (cents). Rows with a currency other than USD are counted in the capture's note. Blank rows and "Total" rows are skipped; rows whose numbers or date cannot be read are skipped and counted.

## The Sales report

- **Filters** (dropdowns with a checkbox list and a search box): Date range (presets Yesterday, Last 7 days, Last 30 days, Month to date, Last month, Year to date, All time, or any dates), Affiliate, Item code, Creative code, Channel type, Channel, Vendor. The default is **yesterday**.
- **Market** buttons: **All**, **Financial**, **Health** (`?mkt=`). A row's market comes from its affiliate's record in Console → Publications, by the same name match as the Affiliate column: **Health** when that publisher (or the brand's publisher) has the **Health** feed, or sits anywhere under a live group whose only niche is Health (Agora Health). A group with several niches (Agora: FinPub and Health) passes nothing down: each member counts by its own feed, so MAHA Movie and NewMarket Health are Health while Agora's financial publishers stay Financial; everything else, affiliates not in Publications included, is **Financial**. Nothing is stored on the rows: changing a publisher's feed moves its sales at once. The console opens on **All**; an organization's Reporting opens on its brand's niche (finance → Financial, health → Health), with All and the other market one click away. Changing the market clears the dropdown filters, and the dropdowns list only that market's values. The AI sales tools take `market` too. Agora Health's sales come in through the same daily sheet (its own Affiliate names); a second daily sheet is not supported, because each daily read replaces the whole day.
- **Pub type** buttons: **All** (default), **Front-End**, **Back-End**, **Product**, from the sheet's Pub Type column (matched ignoring case, spaces and dashes).
- **Group by Creative code** (default): columns Creative code, Mail date (the earliest mail month of that creative code's sales, from the sheet's **Month(Promo Mail Date)** column, e.g. "Dec 2021": when the promo code was created; shown as a month), Pub (pub code · publication name), Orders, Batch revenue, AOV. Opening a row shows a breakdown by IRIS Page 1, Vendor and IRIS link (clickable), with orders, revenue and AOV. A small green **◆** next to a creative code means the code has been put through Promo Analyzer: it links to that promo's record (`/promo-studio/<id>`, tooltip "In Promo Analyzer — open promo: <title>"). The code is resolved to the universal promo record at read time through `promo_codes` (creative and alias rows, matched with case, spaces and punctuation ignored), in one query per page of rows (`features/reporting/promo-links.ts`); deleted and merged-away promos are left out, nothing is copied, and a code with no promo shows nothing. Reporting is console-only, so it links promos of every organization; the helper takes an organization scope for organization views.
- **Group by Pub**: no Creative code column. Opening a row shows that pub's creative codes.
- **Group by Affiliate**: one row per affiliate (no Pub column). Opening a row shows that affiliate's sales by pub. The affiliate is read from the Publications registry, not only the sheet: its text (without "AF: ", case and spaces ignored) is matched to a live publisher's name or alias, else a live brand's, and shown as that record's name with the prefix kept; unmatched text shows as written (`features/reporting/queries.ts` `SALES`). The Affiliate filter and the reporting AI tool use the same names. The rows themselves are never rewritten.
- Totals above the table: Orders, Batch revenue, Average order value, and how many creative codes or pubs.
- Every column sorts (on the server, across all rows); 100 rows per page.
- **AOV** = Batch revenue ÷ Orders ("—" when there are no orders).

## Same-list pull (Promo Model)

The Promo Model's result for each promo is its **same-list pull**: how the promo sold compared with other promos sent to the same lists, over its first 30 days. It is worked out from the sales above, every night, by the job `promo-model.pull` (11:13 PM Eastern time). Nothing in it needs views or clicks.

- **What is counted.** One creative code on one vendor (list), summed over that pair's first 30 days from its first sale. Front-end promos are judged on **orders**, back-end promos on **sales** (Batch revenue, USD). The bucket comes from the Pub Type column (Front-End or Back-End, ignoring case, spaces and dashes); other pub types (Product…), Creative Code `0` (unattributed) and rows with no vendor are left out. Codes are matched the way Promo Analyzer matches them (upper case, letters and digits only).
- **The model.** log(measure) = list effect + promo effect, fitted with shrinkage (k = 2). Lists need at least 8 promos and promos at least 3 lists; a pair counts only once its 30 days are over. **Pull** is the promo effect; **pull rank** is its percentile among promos of the same bucket. Splitting each promo's lists in two and scoring twice agrees at about 0.85 (the ceiling for any prediction).
- **Complete and frozen.** A code's result is complete once it has 30 days of sales on at least 3 lists. The first time it is complete, a **frozen 30-day** copy is saved and never changed; the model is always judged against that copy. A **current** copy is recomputed every night.
- **Re-runs.** A code whose first sale is more than 60 days after its mail month (the month of its earliest Monthly mail date, over all of the code's rows) is flagged as a re-run and reported separately.
- **Predictions.** When a code's frozen pull appears, every prediction made for that code before its first sale (not marked late) gets the pull rank and the date it was measured. Predictions are otherwise frozen: the database refuses any other change to them.
- **Who sees it.** The pulls are console data like the sales, read on the admin console only.
- **Mail month.** Each code's mail month is the earliest `sales_records.mail_date` over all of its rows (any list or pub type; the history was re-imported with the Mail date column, so about 98% of rows have one). Only for a code Reporting has no mail date for, the pull job falls back to the earliest mail month from the model testbed's daily files (`modules/promo-studio/model/artifacts/mail-months.json`, dates only).
- **Frozen rows keep what they had.** A frozen 30-day row is never rewritten, so rows frozen before the mail dates arrived (the first runs, 30 Nov – 1 Dec 2026) keep an empty mail month or the testbed month, and their re-run flag as first saved. Every run rebuilds the current rows, so they carry the Reporting mail month and re-run flag; the promo page takes both from the current row when the frozen one lacks them (`view.ts`). Tracking keeps judging predictions against the frozen pull rank, which the mail month does not change.
- **Not frozen during an import.** While the sales history import is running, nothing is frozen (a half-imported code would be frozen for good); the next run freezes it.
- Code: `apps/web/src/features/promo-model/pull.ts` (the calculation, a port of the model testbed's `pull.py`, checked against it by `tools/promo-model-pull-check`), `run-pull.ts` (reads `sales_records` with the 30-day windows done in SQL and saves `promo_pulls`), job `apps/web/src/jobs/promo-model-pull.ts`.

## Promo Model tables

- Platform (console-only, `platformTx`): `promo_pulls` (current and frozen 30-day pulls), `promo_predictions` (frozen scores; only the pull rank is filled in later, once), `promo_readings` (AI readings of copy, keyed by copy hash; never changed), `promo_model_versions` (at most one in production), `promo_model_experiments` (every experiment needs a hypothesis).
- Organization (row-level security per organization): `promo_codes` (a promo's creative, campaign, list, order-form codes and aliases), `promo_versions` (versions of a promo's copy: the model reads a version; the copy import adds plain-text versions for codes with a pull, `docs/PROMO-MODEL.md`), `copy_lab_comparisons` (copy variants ranked twice, with the split-test winner).
- `promos` also has `bucket`, `breakdown`, `mail_month`, `current_version_id` and `current_prediction_id`; `promo_files` has `storage_key` and `page_number`.

## Promo results from Reporting

The Promo Analyzer reads a promo's real results from these sales rows (`apps/web/src/features/promo-model/reporting-results.ts`), for every promo whose creative codes (its `promo_codes` creative and alias rows, plus the codes in `promos.promo_code`) have rows here; codes are matched the same way as above (`TPU UNICORN - 1` = `TPUUNICORN1`).

- **What it shows** (promo page → Results, `ui/reporting-results.tsx`): the same-list pull grade and percentile (current `promo_pulls` row, as the Predicted pull card), first-30-day orders and revenue counted from the first sale, the number of lists (vendors), the mail dates (the earliest is the promo's Mail date; later ones are "Mailed again"), and the first and last sale.
- **Who sees what.** Orders and revenue only on an organization's own promo page, and summed ONLY over sales rows whose `item_code` is the pub code of a registry publication of a publisher (or publication) linked to that organization (the same join as below). A creative code typed onto a promo can therefore never reveal another organization's money: with no such rows, money is not shown. The console (the console workspace's own promos and `/promo-studio/shared/<id>` opened from the console) sees orders and revenue for any promo, over every sales row of its codes: platform staff see all of Reporting anyway. Another organization's read-only profile shows only the grade, lists and mail dates (no orders, revenue, row count or first and last sale); the directory never carries money. The rows themselves stay console-only.
- **Instead of the Google Sheet.** A promo with Reporting rows never uses its organization's Performance import (Google Sheet sync or upload) for its tier, real-world score, training pairs, calibration or best performers; the import is the fallback for promos with no Reporting rows. An organization whose registry publications (of a publisher or publication linked to it) sell under their pub code here sees "Not needed: results come from Reporting" on the Performance page.
- **Upload suggestions.** The upload form suggests creative codes sold under the chosen publication's pub code (`item_code`), newest first, one per code key: codes only, and only for the organization's own publications (any in the console).
- **Speed.** Every read filters on the code-key expression `regexp_replace(upper(creative_code), '[^A-Z0-9]', '', 'g') = ANY(keys)`, served by the expression index `sales_records_code_key_idx` (with `sale_date`, `mail_date`; migration `20261201230000`). The directory's Mail date column is one grouped read per page view. Nothing is cached on the promo, so a re-import or a new mail date shows at once.

## Mail date

The sheets give the month each promo code was created in **Month(Promo Mail Date)** ("Dec 2021"). It is saved as the 1st of that month (`sales_records.mail_date`) and shown as "Dec 2021". A promo's **Mail date** in the Promo Analyzer is the earliest of these across its creative codes; later distinct ones are shown as "Mailed again". Rows saved before that column was read kept it with their other columns; the job `reporting.mail-date-backfill` (every 10 minutes, 50,000 rows at a time) copies it over, and does nothing once every row has one.

## Mailings (Agora's results for every email send)

**Reporting → Mailings** (`/reporting/mailings`, console and organizations) shows Agora's numbers for every email
send from Agora's daily mailing sheet ("Agora Mailing Data", a ThoughtSpot export), so staff can see how our sends and
our offers perform, and the same numbers appear on the matching iSpy email.

- **Where it comes from.** The sheet link is on Reporting → Sources (Mailings card, `report_sources` id `mailings`).
  Job `reporting.mailings` reads it **every morning at 6:15 AM Eastern**, and **Read now** reads it at once. Same
  rules as the daily sales sheet: an unchanged sheet changes nothing, each mail date on the sheet **replaces** that
  date's saved sends (never adds to them), dates that drop off the sheet stay, two reads at once cannot both save, and
  each saved read keeps a compressed copy of the cells (`sales_captures`). Columns are matched by header name
  (Day(Mail Date), Mailing Subject, Mailing e-List, Mailing Campaign Type, Affiliate, Offer Code, Affiliate (Item),
  Mailing e-List Type, Mailed, Opened %, Clicked % (Delivered), Total Opened, Total Gross Revenue, Total Clicked (Link)…).
- **One send, its offer lines.** The sheet has one row per send and offer code. PubCommand saves one **send**
  (`mailing_sends`: mail date, subject, e-list, campaign type, list type, sender, Mailed, opens, unique clickers,
  revenue) and one **offer line** per offer code (`mailing_offers`: offer code, offer owner, revenue, link clicks), so
  Mailed is never counted twice. A send is the mail date + list code + subject + Mailed.
- **Numbers.** Open rate = total opens ÷ total mailed; click rate = unique clickers (Clicked % (Delivered) × Mailed) ÷
  total mailed; revenue per 1,000 mailed. Totals and groups are always weighted (sums divided), never averages of
  percentages. **Link clicks** (Total Clicked (Link)) are raw clicks on an offer's links, repeat clicks and link
  scanners included, and are shown on offer lines only, never in rates. (The sheet's Mapping tab calls Opened %
  "clicks / mailed"; the data shows it is opens ÷ delivered.)
- **Linked to the Publications registry, never copied.** The sender ("AF: Paradigm Press") and the offer owner are
  matched to registry publishers like Sales affiliates. The e-list code ("WEALTHRE - …", "SKODED", "XAI") is matched
  to a registry list by its editorial or dedicated pub code, then by list name or synonym, then to a publication by
  pub code (or the code without DED), narrowed to the sender's publisher; more than one match is "ambiguous". Unmatched
  lists show in **Lists not in the registry** on the Sources card; staff add the list, or add the code as a synonym on
  the list, in Publications, then press **Link lists again**. Nothing is created from the sheet. Offer codes link to Promo
  Analyzer at read time (◆ mark, `promo_codes`).
- **Market.** A send is Health when its sender publisher is in the Health feed (or under a Health-only group; a group with
  several niches passes nothing down), otherwise Financial (unmatched senders too), the same rule as Sales. **Organizations see every sender's sends in their own
  market only** (Stephen, 2026-12-03); the console sees all, with All / Financial / Health.
- **The report.** Filters: dates (default the last 7 days through yesterday), market, sender, list, publication,
  campaign type, list type, offer, offer owner, Seen in iSpy. Group by send (default), list, publication, sender,
  offer or day; every column sorts; 100 rows a page. A send row opens its offer lines; its subject opens the **send
  page** (`/reporting/mailings/<id>`): results with ▲/▼ against the same list's sends in the 30 days before, offer
  lines, the iSpy copies that caught it and the sheet's facts. Merge tags (`{{…}}`) are hidden from subjects.
- **iSpy match.** After each read, `matchMailingsToIspy` pairs sends with iSpy emails received from the day before the
  mail date to two days after (last 10 days each morning; all days on **Link lists again**): same registry list (strong),
  else same publication, else same publisher, and the subject similarity sets the score and breaks ties. Above the
  method's threshold the match is **auto**; a little below, it is a **possible match**; each email keeps only its best
  send (`mailing_ispy_matches`). The iSpy email page shows a **Send results (Agora)** card (console: every send;
  organizations: only people with Reporting, and only in their Reporting market; the send page's iSpy list only for
  people with iSpy). **Link lists again** re-matches every saved send, 14 days at a time. iSpy or Reporting staff press **Right send** (confirmed) or **Wrong send**
  (rejected: never matched again, unless staff press **Put back** on the send page). Confirmed and rejected matches are never changed by the job.
- **The Brain learns from it** (Stephen's sign-off, 2026-12-03). Job `mailings.teach` (Mondays 6:40 AM Eastern; also
  right after the first mailing read, when the Brain has none of these notes yet) writes Master Brain notes in the
  **Send results** folder, with no AI: one per registry list with at least 3 sends (`mailings:list:<list id>`:
  the 90 days against the 90 days before, rates by campaign type, the 10 best subjects by click rate among sends of
  2,000 or more mailed, and the offers that earn most per 1,000 mailed on that list, with their promo), one per
  publication (`mailings:publication:<id>`: its lists side by side, linked to its Publications record note) and one
  "what good looks like" note per market (`mailings:benchmarks:financial|health`: by campaign type × list type and
  by sender). Titles say which kind: "Send results (list): …", "Send results (publication): …". The 90 days end on
  the last Sunday at least 4 days back, so late revenue has settled. A list or publication with fewer than 3 sends
  gets a short note saying so (no dates, so it is written once) instead of keeping old numbers. A note staff edited
  or deleted is never rewritten. The Brain's conflict check never compares these notes with Publication Setup facts
  (they are statistics). Notes carry their 90-day dates, so they are rewritten every Monday. A note's niche is the
  market of its sends. Each run is audited as `reporting.mailings.taught` (counts only). The same job refreshes the notes of iSpy copies whose matched sends
  became final in the last three weeks (a week after the mail date): a copy note then shows an **Agora send results**
  table (`modules/ispy/README.md`); the copy taught to a brand's Brain leaves the results out, because everyone in the
  organization reads it and those numbers need Reporting access. The first run (and a staff **Right send** or **Put
  back**) refreshes every copy matched to a final send. BrainChat reads the live numbers with `mailings_report` and `mailing_send`
  (`docs/AI-AGENTS.md`). Code: `features/mailings/teach-notes.ts` (pure) and `teach.ts`.
- **Audit.** `reporting.mailings.captured` / `.run` / `.relinked` (`sales_capture`, `report_source`) and
  `reporting.mailings.match_confirmed` / `.match_rejected` / `.match_restored` (`mailing_ispy_match`).
- Code: `apps/web/src/features/mailings` (`parse.ts`, `link.ts`, `sync.ts`, `ispy-match.ts`, `queries.ts`,
  `send.ts`, `status.ts`, the views), job `apps/web/src/jobs/reporting-mailings.ts`.

## Publication size (Pub Size)

**Reporting → Pub Size** (a page under Reporting in the console sidebar, below Sales, and a tab on the Reporting pages) lists every pub code in the daily "Current List Sizes" sheet with its list size (Active Unique Customers) and growth over 1 day, 7 days, 30 days and 1 year, as a number and a percent. The sheet link is pasted on Sources (Publication size sheet); the job `reporting.pub-sizes` reads it once each morning at **7:30 AM Eastern**, retried at 8:30 and 9:30 until today is saved (Stephen, 2026-12-02). A day is logged when the sheet shows new sizes: a read whose sizes are exactly the last day saved changes nothing (before Agora's morning refresh it still shows yesterday's sizes, which are never saved again under today's date), and a read with new sizes saves today (`pub_size_snapshots`, one row per code per day). **Read now** on Sources reads again at any time; a change later the same day then replaces today. Growth compares with the latest size saved on or before that many days ago, so it fills in as days are saved (there is no history before the first day).

- **Organizations** see the same table in the Reporting app (`/reporting/pub-size`): **Org only** (default, their own publications) or **All**, without registry links or the "Not in the registry" list.

- **One record per publication.** A size is linked to the Publications registry by its pub code: the name, type (front-end/back-end), brand and publisher shown are the registry's. Nothing is copied into a new record; the sheet's own text is shown only for codes that are not in the registry.
- **Not in the registry (N).** A button opens the codes no registry publication has. Each one can be added to the registry there (name, publisher and brand pre-picked from the sheet where they match, type from the sheet), through the same save as Console → Publications. Or give an existing registry publication the code in Console → Publications.
- **On the publication profile.** Console → Publications → a publication shows its latest **List size** (with the date).
- **On the organization wiki.** Each publication's wiki page shows its latest list size (subscribers, with the date) next to its status. It is read by the pub code of the registry publication linked to that Publication Setup record, or the record's own code when none is linked.

## AI agents

A super admin's platform AI agent can do the same through PubCommand's MCP tools (`docs/AI-AGENTS.md`): read the setup and the sales (`reporting_status`, `reporting_sales`), and, when the agent may make admin changes, set the sheet links and mapping, read the daily sheet now, and start, stop or clear the history import. Each change needs a reason and is in the platform audit log.

`pub_sizes` reads Pub Size (list sizes and growth over 1, 7, 30 and 365 days, from the same report as the page). Platform agents see every pub code, or one organization's with `organization`. Organization agents (with `performance.read`) see **only their own organization's publications**: the pub codes of the registry publications whose publisher is linked to that organization (`features/agents/org-registry-tools.ts`). They never get sales.

## Joe's Live Boards (live order feeds)

Today's order flow per group, refreshed once a minute: **Reporting → Joe's Live Boards** in the console and in
every organization's Reporting app. It rebuilds Joe's Sandlot dashboards ("Agora Dash" and the Oxford "Live Order
Tracker") inside PubCommand.

- **One source per group** in `live_report_sources` (platform table, platform_only RLS): `maha`, `banyan`, `paradigm`,
  `oxford`, `crowdability`, `validea`, seeded **not connected**. Each links to its **Publications registry publisher**
  (`publisher_id`) and shows the registry name; `name` is only a fallback label for a group not in the registry yet.
  Super admins set each one on **Reporting → Sources → Joe's Live Boards**: how it is read (`kind`), the feed address or
  Keen project ID, the access key (AES-256-GCM with AUTH_SECRET, only a hint is shown), the card label, the publisher,
  the organization, **Show this board** and **Lock board**, with the key header, totals group name and Keen field names
  under **Advanced**. **Save and test** saves, then reads that group's feed once and reports orders and revenue.
  Changes and tests are audited (`reporting.live_source.updated` / `.tested`, target `live_report_source`; never the key).
- **Kinds.** `sandlot_board`: a URL that returns a full board in Joe's format (`revenue, orders, hours[24],
  publications, offers, promos[{campaign, code, url, source, method, orders, revenue}], checked_at`), token sent as
  `Authorization: Bearer …` (or another header named on Sources). `sandlot_group`: a URL that returns every group's
  totals (`groups[{key, name, ok, orders, revenue, note}]`); the group's key defaults to its id. `keen`: the group's
  Keen order stream (a copy of Iterable orders) read directly: 9 queries for "today" in America/New_York (sum, count,
  hourly sum, publication, offer, promo code groupings). Property names are set under **Keen fields**
  (defaults: collection `orders`, `revenue`, `publication`, `offer`, `promo_code`, `campaign`, `promo_url`, `source`,
  `method`). `trackasaurus`: not built yet (needs Trackasaurus API access). `none`: the card shows "Coming online".
- **Cache.** Each feed is read at most once a minute however many people have the page open, and a failed read is
  remembered for 30 seconds so a feed that is down is not hit by every open page (`features/live-reporting/cache.ts`,
  on `globalThis`). The source's status is written only when it changes.
- **Access.** Everyone with Reporting sees every card and every board. **Locked** boards show only their top-line
  numbers (revenue and orders today) to everyone else; their hourly numbers count in the all-groups chart but are not
  sent on their own, and the full board opens only for members of the linked organization (and in the console).
  Locking needs a linked organization.
- **Promo codes** are matched to the universal promo record at view time (`promosForCreativeCodes`); nothing is stored.
- **Nightly snapshot.** Job `reporting.live-snapshot` (11:55 PM Eastern) saves each connected group's board, or its
  totals, to `live_order_snapshots` (one row per group per Eastern day), keeping each day's offers, promo codes,
  sources and hours. Nothing reads the snapshots into the Brain yet.

## Rules

- Sales data may teach the Master Brain (Stephen's sign-off, 2026-11-29). Console BrainChat reads it live with `sales_report` / `sales_breakdown` (staff with `platform.reporting.view` only), and what staff learn from it in chats can be saved to the Brain. Organization users and agents have no sales or mailing tools. A sales finding saved as a Master Brain note reaches organizations only if that note is pushed down to them, like any other note.
- Deleting a source or a read is blocked while rows still point at it. Every change on Sources and every saved read is in the platform audit log (`report_source`, `sales_capture`), with counts only.
- Code: `apps/web/src/features/reporting` (parsing, capture, history tabs, queries, the filter bar and table), `apps/web/src/server/reporting-actions.ts`, pages in `apps/web/src/app/sites/admin/reporting`, jobs `reporting.sales-capture` and `reporting.sales-history`; the same-list pull in `apps/web/src/features/promo-model` (job `promo-model.pull`). How the model is tracked against it: `docs/PROMO-MODEL.md`.
