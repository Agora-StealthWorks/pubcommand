---
title: "Track Record: Live portfolios that follow your Airtable or Google Sheet"
date: 2026-12-03
summary: "Portfolio Manager now has Live portfolios. They follow a publication's Track Record (the shared Airtable or its Google Sheet) and refresh every hour, and you can add all of them in one click. You can still close, update and add positions in them, and your changes stay in PubCommand."
apps: [performance]
---

- **Two kinds of portfolio.** `track_portfolios.kind` is `PRIVATE` (kept only in PubCommand, as before) or `LIVE`
  (follows a Track Record source, `track_portfolios.service_id` → `track_record_services`, with an optional
  `source_portfolio` for one tab/portfolio; empty means the whole publication). Both use the same positions, gains,
  stats, public link, widget and CSV export.
- **Adding.** Portfolios page: the **New portfolio** box has a Live side (pick publication and portfolio, **Add Live
  portfolio**) and a Private side (**Create Private portfolio**). **Existing Track Record portfolios** lists source
  portfolios not added yet, with **Add** and **Add all N**. Actions in `apps/web/src/features/trackrecord/live-actions.ts`.
- **Sync.** Live portfolios refresh after each successful Track Record sync (`record/sync.ts` →
  `syncLivePortfoliosForService`, hourly) and on **Sync now**. The pure planner is `modules/performance/live.ts`:
  positions remember their trade by `track_positions.source_key`; a position a person changed (`edited_at` set) is
  never overwritten; a position a person deleted is not brought back; a trade that left the source removes its
  position unless it was edited; positions added in PubCommand are never touched; trades that cannot become a position
  are skipped, never guessed at. Last result in `last_sync_at` / `last_sync_message`.
- **Edits stay in PubCommand.** Nothing is written to Airtable or the sheet. Edited positions show an **Edited** tag;
  **Undo my changes** on the position page brings back the source's version (only when the position has no fills).
  **Make it Private** (portfolio Settings tab) stops following the source and keeps every position.
- **Permission.** New `performance.positions.edit` (close, update and add positions). Classified as read access, so
  everyone who can see Track Record has it by default; org admins can remove it through roles. Deleting a position and
  managing portfolios still need `performance.write`.
- **Console.** Admin console → Track Record shows a **Send portfolio changes back to the source** switch
  (`track_record_connection.write_back_enabled`, default false). It is off platform-wide and disabled: write-back to
  Airtable / Google Sheets is not built.
- **Unchanged.** The Track Record Overview (publication records) still reads only the Airtable / sheet trades.
- **Audit.** `trackrecord.portfolio.created` (`kind: LIVE`), `trackrecord.portfolio.synced`,
  `trackrecord.portfolio.unlinked`, `trackrecord.position.reverted`.
- **Migration** `20261203120000_live_portfolios` (additive: new columns with defaults or nullable, two indexes, one FK
  with `ON DELETE SET NULL`).
