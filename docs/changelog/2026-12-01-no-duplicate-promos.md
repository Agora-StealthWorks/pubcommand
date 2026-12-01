---
title: One promo, one record (no more duplicate promos)
date: 2026-12-01
summary: Each promo now exists only once. The admin console reads the original promos instead of keeping its own copies, The Oxford Club and Monument Traders Alliance promos that only lived in the console now belong to The Oxford Group, and possible duplicates are set aside for a person to check.
apps: [promo-studio, console]
---

- New `apps/web/src/features/promo-model/dedupe.ts`: `planDedupe()` (read-only plan: fold console copies into originals; move console promos published by The Oxford Club / Monument Traders Alliance into `oxford-group` on the brand of that name, or merge them into the same promo already there by cleaned-text hash, same file name with ≥ 0.9 shingle Jaccard, or the same creative code; fold exact same-org duplicates; flag near duplicates (Jaccard ≥ 0.6 or same normalized title) in `promo_duplicate_flags` with Jev's probability; set `ownership`), `applyDedupe()` (one transaction per line, platform audit `promo.merged` / `promo.moved` / `promo.ownership_set` / `promo.duplicate_flagged`, idempotent) and `resolveMergedPromo()`.
- Merged promos: `merged_into_id` + `deleted_at`; children the winner lacks (analyses, files by sha/name, versions by copy hash, codes) move to the winner. Moves update `organization_id`/`brand_id` on every table with `promo_id` + `organization_id` except the immutable platform rows (`promo_readings`, `promo_predictions`) and activity records (calendar, iSpy sends).
- The org promo page redirects a merged promo to its winner (another organization's site when the viewer may open it), else shows "This promo was merged into another promo".
- `console.past-data`, the Past data button and the vault import no longer copy promos, analyses, files or packages into the console; `syncPromosToMasterBrain` skips merged promos; the OxfordHub import finds already-imported promos in every organization.
- New platform agent tool `promo_dedupe` (`dry_run` → plan + `plan_hash`; `apply` with that hash), admin agents only, never BrainChat. It plans only the console workspace and `oxford-group`, without Jev; Jev scores at most 50 new flags after an apply.
- Safety rules: market publishers are an explicit list (others → `unknown_publisher`, left internal); copies without an original → `orphan_copy`, left internal; a shared creative code needs ≥ 0.6 text similarity to merge (else flagged); text rules need ~150 words / 1,000 characters; a failed core update rolls a move back; audit entries carry every moved row id and the analysis version map.
- Promo Model scoring: when Jev decides a missing front-end/back-end bucket it reads the version being scored and the change is written to the organization audit log (`promo.bucket_set`).
