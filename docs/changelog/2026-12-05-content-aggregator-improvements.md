---
title: "Content Aggregator: easier on phones, a shorter new-feed setup"
date: 2026-12-05
summary: "Making a feed now takes three steps, and the options start filled in for you. On a phone, an article opens full-screen with a button back to the list. Learn voice now works only on sources you track."
apps: [aggregator, console]
---

**Reader on phones** (`apps/web/src/app/sites/org/[slug]/aggregator/[feedId]/page.tsx`, new
`features/aggregator/reader-focus.tsx`): below the `lg` breakpoint an open article hides the list and shows
"← Back to articles"; `ReaderFocus` scrolls the reader into view when it opens or changes. On wide screens the reader
stays beside the list (sticky, with the ✕ close).

**Wizard: three steps** (`features/aggregator/wizard-form.tsx`): What you want → A few questions → Review and create.
The old Options step is gone: the feed name sits on the review step, and the options (frequency, duration, who
collects, scan X, charts, sharing) are one summary line in a `<details>` with "Change options". "Create feed" is disabled
while "Until a date" has no date.

**Settings: Connect GrokBot** (`aggregator/settings/page.tsx`, `features/aggregator/data.ts`): the GrokBot panel is a
collapsible "Connect GrokBot" section, open only when a live feed has engine `GROKBOT`/`BOTH` or the organization's
`defaultEngine` is not `PUBCOMMAND` (`grokInUse`).

**Learn voice needs a tracked source** (`[feedId]/sources/page.tsx`, `features/aggregator/actions.ts`,
`pipeline.ts`): the toggle shows only for `TRACKED` links; `setLearnVoice` refuses others ("Track the source first.");
moving a link to `MUTED` or `SUGGESTED` sets `learn_voice = false`. Voice samples are learned only from tracked
sources, and nothing from a source muted in that feed (even a manual add) writes a Content Library note.

**Content Library: taking back** (`features/aggregator/library.ts`): `retireArticleNotes()` (on `deleteArticle`)
soft-deletes the article's note and its chart notes, and `retireVoiceNote()` (on mute/suggested of a learn-voice
source, or Learn voice turned off) the source's voice note, unless another feed in any organization still holds the same story or chart, or
still tracks that source with Learn voice on. Notes are hidden with `deleted_at`, not erased; writing the same note
again clears it. Deleting a whole feed still keeps what it taught. Chart notes match the image address without its query string, an
article note with no link or hash is keyed by the article, and the migration turns Learn voice off on untracked sources.
New indexes on `aggregator_articles` (content hash, url), `aggregator_assets` (original url) and `aggregator_sources`
(kind, key) keep these checks fast.

**Search and console page**: migration `20261208100000_content_library_search` adds `content_library_notes.deleted_at`,
a generated `search_vector` (title A, body B) with a GIN index, GIN indexes on `topics` and `tickers`, and a
`(deleted_at, updated_at)` index. `searchContentLibrary()` now uses full-text search plus exact topic/site match
(newest-written first without words), date filters on `updated_at`, and offset paging (`{ notes, more }`). Console →
Master Brain tab "Content Library" is renamed **Aggregator content** (`/brain/content`), with "Written on or
after/before" date fields and ← Previous / Next → pages (60 per page); counts exclude taken-back notes.

**New MCP tool `search_content_library`** (`features/agents/content-library-tools.ts`, read-only, platform agents
only; organization agents never see it): words, `kind`, `ticker`, `since`/`until`, `limit`, `offset`. Documented in
`docs/AI-AGENTS.md`; module docs in `modules/aggregator/README.md`.
