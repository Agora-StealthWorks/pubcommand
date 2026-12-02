---
title: Promo Brain notes follow Publications
date: 2026-12-02
summary: When a promo is linked to a different publisher, publication or guru, its Brain notes now update by themselves, with no new analysis. Staff can also refresh every promo's notes at once from Usage → Jobs. Training library examples now link to their publication in Publications.
apps: [promo-studio, knowledge, console]
---

- `features/promos/reteach.ts#reteachPromoNotes` rebuilds a promo's brand Brain notes (`promo:<id>`, `promo-intel:<id>`,
  `promo-copy:<id>`) from its stored current analysis and current registry links, with the analyzer's own builder
  (`features/promos/analysis-notes.ts`, now shared by `teachAnalysis`). No AI call. Same sourceRefs (upsert, never a
  duplicate); unchanged notes are not written; notes a person edited or deleted (`knowledge_pages.updated_by_id` /
  `deleted_at`) are kept; OxfordHub imports and console copies only get existing notes refreshed. Each write is
  audited `brain.promo_note_retaught` on `knowledge_page`.
- Re-teach after a link change: Save links (`linkPromoRegistryAction`), Publications → Unlinked promo fields (Link,
  Create), Intel's Set publisher (`relinkHandoffPromo`), `linkPromoRegistry` when it set a link (`reteach: false`
  after a review, where the analyzer teaches right after, and for new imported promos), and `runLinkRegistry` for the
  promos it linked. Runs after the response (`after()`) in a request, in the background elsewhere; never fails the caller.
- New job `promo-model.reteach-notes` (weekly, Sunday 3:41 AM Eastern; Usage → Jobs → Run now; MCP `run_job` with
  `dryRun`): every live promo in pages of 25, idempotent, log line and result with the counts (promos, without an
  analysis, changed / would change, unchanged, kept, not taught, failed). Real runs audited `promo_model.notes_retaught`.
- Migration `20261202120000_training_example_publication_ref`: nullable `promo_training_examples.publication_ref_id`
  (UUID) with an index. No backfill. OxfordHub examples take their promo's linked publication; brain-vault order forms
  resolve the file's pub code; Training library entries resolve the typed publication; component and best-performer
  examples take the promo's link. The `publication` text is kept only when there is no link. The Packager ranks the
  same publication by id first (text fallback only without a link), the library and the Packager prompt read the
  name from the registry, and publication merges move the links.
- The brain-vault import now audits through `appendOrgAudit` (promo created, Brain imported, order-form examples
  `packager.example.created` on `promo_training_example`).
- Intel: captures not yet linked to registry gurus and lists (including VidRipper videos, which no Gmail sync touches) are linked every 5 minutes by `intel.video-capture` (`backfillAllRegistryLinks`, 100 per brand a run).
- The refresh also writes a promo's brand Brain notes when they are missing (an analysis whose first teach failed, or an older format that only reached the Master Brain). Console copies and OxfordHub promos only get existing notes refreshed, never new ones.
- The refresh never overwrites or brings back a note staff edited or deleted, even one changed while the job runs (`teachBrain` `onlyIfUnedited`), and covers analysed promos of live organizations only.
