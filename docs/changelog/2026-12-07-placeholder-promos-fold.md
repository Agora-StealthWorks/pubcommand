---
title: No more duplicate promos when the real copy arrives
date: 2026-12-07
summary: Some promos appear in the directory with only their code and results, before anyone has the copy. When the real promo comes in later with the same code (for example from VidRipper), the two now become one promo automatically.
apps: [promo-studio]
---

The results-records job makes a placeholder promo (title = the creative code, no copy) for each creative code that has
results in Reporting and no promo. A promo that arrived later with the same creative code (spaces and punctuation
ignored) did not replace it, so the directory listed both (e.g. `SEIELONAUG-1` from VidRipper and the placeholder
`SEI ELON AUG - 1` in the console workspace).

New `promo-model/code-placeholders.ts` `foldCodePlaceholders()` folds an untouched placeholder (source
`results_records`, no copy, versions, analyses or files) into the one other live promo with the same creative code,
using dedupe's `foldPromo` (soft merge: `merged_into_id`, `deleted_at`; rows follow; old links resolve). Same
organization or a console placeholder: folded. Another organization: flagged (`same_code_placeholder`) for Console →
Promo model → Duplicates. It runs after a promo's codes are saved (`syncCodesFromPromoCode`, `setCreativeCode`) and
nightly (job `promo-model.fold-placeholders`). Audited as `promo.placeholder_folded`.
