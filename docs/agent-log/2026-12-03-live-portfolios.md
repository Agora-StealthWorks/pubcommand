# 2026-12-03 Live portfolios (Track Record → Portfolio Manager)

## What shipped
- Portfolio Manager has **Private** and **Live** portfolios that work the same way (gains, stats, public link, widget,
  CSV, weekly report, Brain). A Live portfolio follows a publication's Track Record source (Airtable or Google Sheet):
  positions are copied from `track_record_trades` after every successful record sync, on **Sync now**, and when added.
- The Portfolios page lists every existing Track Record portfolio not yet added (**Add**, **Add all**).
- People can close, update and add positions in Live portfolios; the sync keeps a person's version (`edited_at`),
  **Undo my changes** brings the source back, **Make it Private** stops following. Sheet trades whose key changes
  (close date / return are in the key) are matched again by symbol, open date and side.
- New permission `performance.positions.edit` (classified read, so on for everyone; backfilled to every role and
  template with `performance.read`). Delete and portfolio management stay `performance.write`.
- Console → Track Record shows "Send portfolio changes back to Airtable and Google Sheets": off for every
  organization (`track_record_connection.write_back_enabled`). The writer is not built.
- Migration `20261203120000_live_portfolios` (additive; partial unique index on live `(portfolio_id, source_key)`).

## Open
- Writing changes back to Airtable / Google Sheets (the switch exists, the writer does not).
- Live portfolio Brain notes repeat what the publication-record notes already hold; consider labelling them mirrors.
- Unknown editor names in a source are named in the sync message only, not in a review list.

## Lesson
- `tenantDb()` only allows find*/count/create/updateMany/deleteMany. `createMany` and `groupBy` throw
  `TenantIsolationError` at run time (typecheck passes): use `withOrgContext(rawPrisma(), orgId, tx => …)`.
- A reviewer that runs the database tests applies pending migrations to the shared local database. Editing that
  migration afterwards leaves the local database on the old version (role-template tests then fail locally only).
