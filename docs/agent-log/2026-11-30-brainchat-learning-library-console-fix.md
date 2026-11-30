# 2026-11-30 · BrainChat speed and learning, the Book Library, and a console outage fix

## What shipped
- [#64](https://github.com/Agora-StealthWorks/pubcommand/pull/64): `ticker_lookup`.
  - One call returns a stock's Track Record trades across all publications, editor bios and Brain claims. NVDA came back in 0.85 s on production.
  - Router fix for stock-pick questions, and a prompt for fewer, parallel tool rounds.
  - Fast mode is off by default (Stephen); `BRAINCHAT_FAST=on` turns it on.
- [#69](https://github.com/Agora-StealthWorks/pubcommand/pull/69): BrainChat learns from conversations.
  - 👍/👎 with an optional correction on each answer.
  - Nightly job `brain.chat-learn` saves facts, corrections and insights as unreviewed notes in `BrainChat learnings/*`.
  - Labelled unverified in search, with a "to review" count on BrainChat's start page.
- [#71](https://github.com/Agora-StealthWorks/pubcommand/pull/71): Master Brain → Library.
  - Upload books; job `brain.book-learn` writes a lesson per section, a summary and a frameworks note into `Library/<Author>/<Title>`.
  - Scanned PDFs are read as pages (pdf-lib).
- [#73](https://github.com/Agora-StealthWorks/pubcommand/pull/73) and [#75](https://github.com/Agora-StealthWorks/pubcommand/pull/75): console outage fix (see Lessons).
  - The console workspace is found through the slug history.
  - Its slug can no longer be changed.
  - The slug `pubcommand-console` is restored by a guarded migration (Stephen approved; a manual backup was taken first).

## Open
- Stephen uploads the 24 books from the brain repo's `Resources/Books/` and the 4 PDFs in `Resources/Industry Tactics/` in Master Brain → Library. Agents cannot upload to production.
- **Production Postgres has no backup schedule.** Only manual snapshots exist: 2026-11-22, and "Before console slug restore 2026-11-30". Stephen should turn on daily backups in Railway (Postgres → Backups).
- Not yet built:
  - BrainChat for organizations (Phase 3);
  - Jev in the Promo Analyzer (Phase 6);
  - nightly brain-repo sync;
  - per-user BrainChat memory (preferences were taken out of the shared Brain);
  - calendar, funnels and research data tools.
- The brain repo branch `claude/nice-davinci-07walz` (CLAUDE.md: sales may teach the Brain) is not merged.
- Who changed the console workspace's slug around 13:00 UTC is still unknown. The platform audit (`org.slug.overridden` / `agents.admin.org.renamed` / `settings.slug.changed`) will show it.

## Lessons
- **The console workspace is found by slug.** Renaming it (org Settings, the console override, or the platform agent tool) broke `/api/mcp`, BrainChat's data tools and the console apps after the next restart.
  - The id is cached per process, so the break only showed after a deploy.
  - `changeOrganizationSlug` now refuses to rename it.
  - Any code that resolves the console org by slug (`hostOrganization`, `getOrgContext`) must keep working only with the real slug, not a redirect.
- **Never use the local `DATABASE_URL` as Prisma's shadow database** (`prisma migrate diff --shadow-database-url`): it wipes the database. Recreate it with `DROP/CREATE DATABASE` plus `pnpm db:migrate`.
- **Two migrations with the same timestamp landed on main twice today** (130000, 140000). Before pushing, check `ls migrations | tail` after merging main, and pick a later stamp.
- **A test must not assume seed data** (e.g. a plan): CI's database starts empty.
- **Running `turbo test` across packages in parallel against one local database** can make database tests collide; CI runs them with `--concurrency=1`.
