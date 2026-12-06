# 2026-12-06 · Support Knowledge upgrades (Merlin parity + FAQ import)

## What shipped
- Audit of Support Knowledge vs Merlin (`~/GitHub/merlin`). Missing pieces brought over in a simple form:
  promos as a source (quoted copy, own promos only), agent tone / topics to avoid / price answer wording with an
  advice-and-gate warning, AI-drafted answers for gaps, per-agent 30-day stats, "Needs a check" for records
  unchanged for 180 days.
- New: bulk FAQ import (Word, PDF, Excel, CSV, Markdown, text, shared Google Doc/Sheet link, or pasted text) →
  draft FAQ records; personal details scrubbed; matching open gaps resolved.
- Track Record fix: `lookup_trades` read Portfolio Manager portfolios with a public link (usually none), not the
  official publication records. It now reads `track_record_trades` in the database (filtered, `take: 200`) and
  returns the record's own return.
- Shared upload reader `apps/web/src/lib/file-text.ts` (adds .xlsx); BrainChat uses it.
- Migration `20261208120000_support_kb_upgrades` (additive; dated after main's newest migration on purpose).
- PR: see the branch `claude/support-kb-upgrades`.

## Still open
- Not done (kept simple): guru strategies category and direct `get_promo` / `get_guru` / `get_publication` agent
  tools from Merlin; order-form / sign-up links per price; Wistia transcripts for promos.
- UI proposals not taken: "Advanced" toggle for rarely-changed agent settings; grouping the Sources page.
- Not checked in a browser; production agents need their tone/price settings filled in by hand.

## Lesson
- `pnpm` is not on PATH in this desktop environment: use `npx -y pnpm@10.33.4` (a shim script works). Database
  tests need `DATABASE_URL=postgresql://postgres:postgres@localhost:5432/pubcommand`; local Postgres is running.
- A support feature that reuses a "load everything" helper (`tradesFor`) on a public API path is a performance
  trap: query the rows you need with a limit.
