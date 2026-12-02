# 2026-12-02: Promo Backtest Data, brand sync, and the "one record everywhere" audit

## Shipped

- [PR #109](https://github.com/Agora-StealthWorks/pubcommand/pull/109): Promo Model → Tracking gets **Promo Backtest Data**. It compares promos scored after they ran with their frozen 30-day result rank, split into "not used to build the model" (fair) and "used to build the model" (flatters it). Sibling codes and testbed copies count as trained.
- [PR #114](https://github.com/Agora-StealthWorks/pubcommand/pull/114): registry brands and organization brands stay in step both ways (`features/publications/org-brand.ts`).
  - Quick add, Manage, Settings add/rename/remove and publisher link/save each keep the other side in step; the nightly sweep in `ispy.sync-publication-setup` catches anything missed.
  - Unlinks are remembered, and publisher forms go through Link/Unlink.
  - Fixes Money and Markets (Banyan Hill). A read-only production check showed it is the only brand the first sweep creates.
- [PR #115](https://github.com/Agora-StealthWorks/pubcommand/pull/115): the deep audit Stephen asked for ("make sure the new schema is used everywhere"). Seven workstreams in parallel worktrees, then QA, UI, database and brain reviews:
  - **Promos link by id.** Upload/Details lose the text fields. Analysis, imports, Intel, VidRipper and iSpy hand-offs write registry links; unmatched names go to review.
  - **Records found by id.** The wiki lists promos by `publication_ref_id`; pub-code changes re-point list mappings and calendar promos; Manage refuses duplicates.
  - **Registry ↔ Publication Setup sync repairs** (merges, restores, editor ↔ guru links, purge, brand moves).
  - **Calendar promos link Publication Setup by id.** Migration `20261201270000_calendar_promos_linked`; production had 0 calendar promos.
  - **Intel uses the registry.** No own competitors, experts or lists; migration `20261201283000_intel_registry_links`. Unmatched experts stay visible as "(not in Publications)".
  - **Promos → Publishers & gurus** is a read-only view of the registry records; per-brand overrides retired.
  - **Promo Brain notes** carry registry names and `registry:<type>:<id>` keys.

## Open

- **Re-teach promo Brain notes.** Promo notes are not re-taught when links change, and notes written before #115 keep their typed text. Needed: a no-AI re-teach from the stored analysis, run once after deploy (dry run first) and after link changes.
- **Unused tables and columns.** `intel_competitors`, `intel_entities` of kind expert/list, `promo_entity_overrides` and `ispy_gurus.secondary_publisher_ids` are now unused. Dropping them needs a reviewed migration and Stephen's OK.
- **Remaining copied text.** OxfordHub and vault training examples still store publication text, and the vault import audits with `db.auditLog.create`.
- **Railway backups.** The daily backup schedule shows no scheduled backups (newest was a manual one). Stephen to check Railway → Postgres → Backups.
- **Promo scoring.** The score-unscored run is still going; retry the failures when it ends.

## Lessons

- Parallel worktree agents each merge `origin/main` at start, so later agents should merge the earlier agents' local branches (`git merge worktree-agent-…`) when they touch the same files. Integrate in a separate worktree (`git worktree add ../integrate`) and run the full suite there before opening the PR.
- When a reviewer's fix changes a function's contract (here, `loadMarketPromoView` now requires a viewer), grep every caller, tests included. CI caught one test that typecheck could not, because tests are excluded from `tsc`.
