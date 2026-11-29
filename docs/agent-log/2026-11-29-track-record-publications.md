# 2026-11-29 · Track Record: the OxfordHub publication records, for every brand

## What shipped
- Track Record's Overview (`/performance`) is now the OxfordHub Track Record (trackrecord.oxfordhub.app),
  rebuilt for any brand instead of MTA only: Quick access menu, market strip, "This week across <brand>",
  one card per publication; a publication page with summary, breakdowns, open positions, filterable closed
  trades and CSV export.
- Track Record → Settings assigns each Publication Setup publication to the shared Portfolio Tracker Airtable
  (Pub Code dropdown; codes may differ from ours) or its own Google Sheet (tabs, header-based columns, editor
  shorthand), or Not tracked. Hourly job `performance.record-sync`; Sync & data checks page.
- Wiki publication pages show a Track Record box. Each sync refreshes a Brain note per publication.
- Admin console → Track Record: master view of every organization's publications, the Airtable Pub Codes and
  their links, Sync all, and the shared connection (Airtable token, optional Google service account).
- The old portfolio list moved to `/performance/portfolios` (Portfolio Manager); its pages are unchanged.
- Mockups: https://claude.ai/artifact/VjHmpjiJzMtGb7SDkZZhtV

## Open
- Staff must connect the Portfolio Tracker base in Admin → Track Record (token with read scope) and, for private
  MTA sheets, add a service account key; then MTA's publications are assigned in Settings.
- Not ported yet: Log a trade (writes to the sheet), Widgets and public pages for publication records,
  suggested testimonials. The weekly email was out of scope by request.
- The OxfordHub sheets had per-layout parsers (War Room blocks, broker exports with fill rows). The new reader is
  header-based; check MTA's real sheets after connecting and use the column overrides or a cleaner tab if a
  layout does not read.

## Lesson
- Two migrations landed with the same timestamp on the same day; rename yours to a later stamp after merging main
  and update the local `_prisma_migrations` row.
- A `sr-only` label (absolutely positioned) inside a scrolling table escapes the scroll box and widens the page
  on phones; give its cell `relative`.
