# Track Record (module `performance`)

Route `/performance`, finance brands only (the nav hides it elsewhere and `trackAccess()` refuses it). Health and
general brands are left out of Track Record completely: the console's master view and its bulk actions, the hourly
sync, the Wiki box and the Brain notes all skip them (`features/trackrecord/record/scope.ts`).
Permissions: `performance.read` (view everything), `performance.write` (add/edit/close/import, archive, public links,
publication sources, portfolios), `performance.positions.edit` (close, update and add positions in Private and Live
portfolios; classified as read so everyone who can see Track Record has it until a role takes it away).

Track Record has two parts, both under one sidebar entry with sub-pages Overview, Portfolio Manager, Sync & data
checks and Settings:

1. **Publication records** (the Overview, `/performance`): the OxfordHub Track Record, for every brand. Each
   publication's closed trades are read from its source and shown with the publisher's own summary table.
2. **Portfolio Manager** (`/performance/portfolios` and the tabs Portfolios, Call archive, Import, Weekly report):
   **Private** portfolios kept only in PubCommand and **Live** portfolios that follow a publication's record (below),
   both described under "Portfolio Manager pieces".

## Publication records

- **Sources.** Each publication from Publication Setup is assigned in **Track Record → Settings**
  (`/performance/settings`, `performance.write`) to one of:
  - **Airtable**: the one shared Portfolio Tracker base every publication uses. The publication picks its Pub Code
    from a dropdown of the codes found in the base (the Airtable code may differ from ours: Airtable "MTA" is The
    War Room). Its Airtable portfolios can be left out, renamed or merged. One position = one trade: entry and exit
    are the weight-averaged opening and closing trade prices, side from the first opening trade, weight = opening
    weight (blank = 1); closed when it has a close date and closing trades; cash and dividend lines are ignored.
  - **Google Sheet**: the publication's own sheet (MTA's services use these). Settings take only the sheet link:
    the whole spreadsheet is read (with the shared service account through the Sheets API, otherwise the `.xlsx`
    download of a sheet shared "anyone with the link can view"). Every tab with a trade list (a header row in the
    top 20 with Symbol and Open date; usual names such as Ticker, Entry Date, Gain %, B/K are understood) is read;
    other tabs (summaries, notes) are skipped quietly. Whole-record tabs ("Since Inception", "All trades") are read
    first and a trade already read from another tab (same symbol, dates and return) is counted once, so month and
    year tabs never double-count. Period and whole-record tabs go to portfolio "Main", other tabs use their name. A
    second header row lower in a tab switches the columns below it. "Tabs found on the last sync" (stored in
    `detected_tabs`) lists every tab, read or skipped and why, with optional per-tab choices (leave out, portfolio
    name, in or out of the headline numbers; a tab out of the headline gets its own table). Column names can be
    overridden per field, and editor shorthand (`B = Bryan Bottarelli`) maps editor cells. The sheet's own return is
    used; without one it is worked out from entry/exit. Rows that look like trades but cannot be read are listed,
    never guessed at.
  - **Not tracked**: hidden from Track Record.
  "Match unassigned to Airtable by pub code" links every unassigned publication whose code is in the Airtable.
- **Sync.** Saving settings, "Sync now" and the hourly job `performance.record-sync` re-read the source and
  replace the publication's stored trades (`track_record_trades`) in one transaction (`record/sync.ts
  replaceTrades`: inserts in batches of 500, up to 2 minutes, all or nothing): the source is the record,
  so a row fixed or removed there is fixed or removed here. A failed read keeps the trades and records why.
  Nothing is ever written back to Airtable or a sheet. **Sync & data checks** (`/performance/sync`) shows each
  publication's last sync and the rows that need a look.
- **Display options** per publication: type (Trading, Trading & investing, Long-term: groups the home page and the
  Quick access menu), plain or weighted average, each editor's numbers separately, premium captured on put sells,
  benchmark (S&P 500, Nasdaq 100, Russell 2000, Dow 30, MidCap 400).
- **Home** (`/performance`): date, "Quick access: Pick a service" dropdown, market strip (S&P 500, Nasdaq 100,
  Russell 2000 by ETF: last, week, month and year to date; hidden when market data is off), "This week across
  <brand>" (closed trades, winners, win rate, average return and top trades of the trading publications), and one
  card per publication with its summary table and this week's best trade.
- **Publication page** (`/performance/p/<publicationId>`): performance summary (This Week, Last Week, Month to
  Date, Year to Date, Since Inception × trades opened, closed, winners, win rate, average or weighted average,
  benchmark over the same days, average days held), separately tracked tabs, breakdown by editor and by portfolio
  for a chosen period, open positions, closed trades with filters (ticker, portfolio, editor, result) and a CSV
  export of the filtered trades.
- **Stats rules** (`record-stats.ts`): a period holds trades closed in it (New York dates); winner = return > 0;
  weighted average = Σ(return × weight) / Σ weight; benchmark = the ETF's close-to-close over the trade's own days.
  The number of losers and the worst trade are never shown.
- **Wiki.** Every Wiki publication page with a record shows a Track Record box: closed trades, win rate and
  average return for month, year and since inception, the year's best trade and each editor's numbers. The "Full
  record" link shows to people with `performance.read`.
- **Brain.** Each successful sync refreshes one note per publication in the brand's Brain (folder Track Record,
  `sourceRef trackrecord-publication:<publicationId>`): aggregates only.
- **Admin console → Track Record** (`/track-record`, staff with `platform.orgs.view`; changes need
  `platform.modules.manage`): the master view of every active publication of every finance brand, from Publication
  Setup (source or "Not set", link, closed trades, win rate, average return, last sync; unassigned publications whose
  code is in the Airtable are highlighted), "Link unassigned by pub code" (gives every publication without settings
  the Airtable when its code is there; never changes one already set), every column sortable, and per row **Edit** (the same settings form
  as Track Record → Settings, at `/track-record/p/<publicationId>`, with Sync now) and **Open ↗** (opens the
  publication's record on its organization site via `/performance/open/<publicationId>`, which switches to the
  publication's brand first); the Pub Codes found in the shared Airtable and which publication each is linked to,
  "Sync all now", and the connection itself: base, table names or ids (default Portfolios, Positions,
  Trades), Airtable token (read-only scope is enough) and an optional Google service account JSON key whose email
  people share private sheets with. Secrets are AES-256-GCM encrypted with `AUTH_SECRET` in
  `track_record_connection` (a platform table, no organization) and never shown again. Without the service account,
  sheets must be shared "anyone with the link can view".
- Code: pure logic `record-trade.ts`, `record-sheet.ts`, `record-airtable.ts`, `record-stats.ts` (tests in
  `record.test.ts`); server code `apps/web/src/features/trackrecord/record/`; tables `track_record_services`,
  `track_record_trades`, `track_record_connection`. Every settings change and manual sync is audited
  (`track_record_service`; console changes as `track_record_connection`).

## AI agents and BrainChat

Read-only agent tools `track_record_publications` (each tracked publication's record by period, from `statsByPeriod`) and `track_record_trades` (one publication's trades with filters and a `computeStats` summary) live in `apps/web/src/features/agents/insight-tools.ts`. They need `performance.read` in the brand. Platform agents and console BrainChat name the organization. See `docs/AI-AGENTS.md`.

## Portfolio Manager pieces
- **Private and Live portfolios** (`track_portfolios.kind`). Both work the same way (gain engine, stats, public link,
  widget, CSV export, weekly report, Brain note, editors).
  - **Private**: kept only in PubCommand; recommendations added by hand or imported.
  - **Live** (`features/trackrecord/live.ts`, pure planning `live.ts` here): follows one tracked publication
    (`service_id` → `track_record_services`) and optionally one of its source portfolios (`source_portfolio`; empty =
    all). Positions are copied from the publication's stored trades (`track_record_trades`) after every successful
    Track Record sync, on **Sync now**, and when the portfolio is added. Each position remembers its trade
    (`track_positions.source_key`). Editors in the source are matched to Publication Setup editors by exact name or
    slug. A trade with no entry price (open) or no price and no return (closed) is skipped and counted, never
    guessed; a closed trade with only a return gets entry 100 and an exit that gives exactly that return, and is
    not priced against the market. A failed publication sync keeps every position.
  - **Changing Live positions.** People with `performance.positions.edit` close, update and add positions (and
    fills). A changed source position gets `edited_at` and the sync never overwrites or removes it; **Undo my
    changes** clears it and re-copies the source. A deleted position stays deleted. Positions added in PubCommand
    have no `source_key` and are never touched by the sync. **Make it Private** stops following the source and keeps
    every position.
  - **Nothing goes back to Airtable or the sheet.** The platform-wide switch `track_record_connection.write_back_enabled`
    (console → Track Record, "Send portfolio changes back to the source") is off and cannot be turned on yet: the
    writer is not built. The publication records on the Overview still come only from the source.
  - **Adding existing ones.** The Portfolios page lists every source portfolio of the brand's tracked publications
    that is not in Portfolio Manager yet, with **Add** and **Add all**; the New portfolio box has a Live form
    (publication and portfolio picker) and a Private form.
- **Portfolios and recommendations**: symbol, direction, asset type (stock, ETF, option by OCC symbol, other),
  entry/stop/target/exit, weight, notes. Manual add/edit/close, plus CSV import with a dry run (`planImport`).
- **One gain engine** (`gain.ts` `computeGain`): TODAY, PEAK, EXIT (frozen), NONE. Shorts invert. Market prices
  are split-only adjusted (`@pubcommand/market`); `splitFactor` converts them into the entry's basis. It is
  detected from the adjusted close on the entry date (`inferSplitFactor`) unless a person sets it. With no fresh
  quote the last stored quote, then a recorded price, is used and flagged stale (`*`).
- **Stats** (`stats.ts`): win rate, average/weighted/median gain, best/worst, holding period. Internal only.
- **Public-safe view** (`publicTrackRecord`): closed trades only by default, date order, honest stats over every
  closed trade, and no loser count, worst trade or loser list (the type cannot carry them). Served at
  `/p/track-record/<token>` when a portfolio's public link is on, and as a CSV export.
- **Call archive** (`archive.ts`): experts, categories, documented calls with backup files in Postgres bytes,
  gains from the same engine. Lists nothing until an expert is picked or a ticker searched.
- **Legs and fills** (`legs.ts`, Portfolio Manager): a position can be tracked by fills. Each leg (stock, or each
  option of a spread) has OPEN fills (scale in) and CLOSE fills (scale out). Average cost; realized P&L at average
  cost; unrealized marks the open quantity; return = (realized + unrealized) / capital at risk (net debit or credit
  for a spread). A leg closed out completely stays closed; over-closing and closing before opening are refused.
  `computeGain` takes `legs` and delegates, so stats, exports and the public view use the same number. The position
  row caches entry/exit/status/realized from the fills (`fills.ts syncPositionFromFills`).
- **AI read of call backups** (`backup-read.ts`, `image-pdf.ts`): screenshots (PNG/JPEG, wrapped into a one-page
  PDF), PDFs, Word files and transcripts (.txt/.vtt/.srt) are transcribed and the call's fields proposed
  (ticker, direction, date, entry, target, exit, quote). Video/audio are not transcribed; attach a transcript. The
  proposal is stored, never applied: a person opens the form with it filled in and saves. Prices read from a
  document are flagged (`priceCheck`) until a person changes them or marks them checked. AI usage is logged.
- **Embeddable widget** (`widget.ts`): `/p/track-record/widget/<token>` (iframe, posts its height) and
  `/p/track-record/widget/<token>/data` (JSON, CORS). Built only from `publicTrackRecord` plus an allow-list;
  closed trades by default; per-portfolio token that can be rotated or turned off.
- **Weekly report** (`report.ts`): Friday 4:30 pm ET email per brand to the team members picked on
  `/performance/reports` (one email each), auto-send or draft-and-send. No people, notes, loser count or worst trade.
- **Google Sheets / Airtable** (`sources.ts`): connect a sheet (link-shared CSV, or the person's API key) or an
  Airtable table (the person's PAT). Tokens are AES-256-GCM encrypted with a key from `AUTH_SECRET`. The same
  dry-run planner (`planImportTable`) runs first; the hourly re-sync only creates and closes, never deletes.
- **Jobs**: `performance.price-refresh` (quotes, peaks, splits, weekdays every 30 min in market hours),
  `performance.weekly-summary` (Brain note, Fridays), `performance.weekly-report` (email, Fridays),
  `performance.import-sync` (hourly).
- **Brain**: a weekly aggregate note per portfolio, `sourceRef trackrecord:<portfolioId>:<ISO week>`, with a
  "By editor" block (aggregates per credited editor, no symbols).
- **Editors** (`attribution.ts`): an archive expert can be linked to a Publication Setup editor
  (`track_experts.editor_id`; old experts match by unambiguous name). A position's editor is the position's
  `editor_id`, else the portfolio's `default_editor_id`, else the only editor linked to the portfolio's publication
  (exact code/name/slug match), else nobody. Unattributed positions count for no one. The wiki editor profile shows
  the editor's claims archive and one summary per publication from their positions only
  (`features/trackrecord/editor-profile.ts`, `features/wiki/editor-track.tsx`). CSV/Sheets imports take an optional
  `editor` column (name or slug).

Numbers never come from the AI. Server code: `apps/web/src/features/trackrecord/`.
Quotes are cached per org in `track_quotes` (10 minutes); responses also use ChartBuilder's `market_cache`.

## Tests
`pnpm --filter @pubcommand/modules test`
