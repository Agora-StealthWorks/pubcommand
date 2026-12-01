---
title: Only real before-mailing predictions count
date: 2026-11-30
summary: Promo predictions made before a promo mails are now kept apart from scores of older promos. Only the before-mailing ones are used to check the model. Re-analyzing old promos no longer starts a new prediction by itself.
apps: [promo-studio]
---

- Every prediction stores its scoring context in `parts.context`: `pre_mail` (a planned mail month this month or later, no sales on the code, no past Reporting mail month or run start date, not an iSpy/Intel/imported promo) or `backtest`. `scoringContext()` in `apps/web/src/features/promo-model/pipeline.ts`. Missing context counts as backtest.
- Web search on the second reading only for `pre_mail`. `afterReview` no longer forces it.
- Automatic scoring after a review only for a promo created through the upload form (`promos.source = "upload"`) with a planned mail month, no prediction yet, on its first review (`shouldAutoScore`). + Add new draft with "Score it" still scores; everything else uses Score now. Bulk re-analysis no longer spends reader tokens on old promos.
- At most 2 scoring runs at once per server (others wait in memory); a transaction-level advisory lock on promo + copy hash + model version stops duplicate predictions unless Score now re-scores. Automatic runs do not retry a failed transcription for an hour. The head-to-head group strips each earlier promo's own codes.
- Tracking (`tracking.ts`): coverage, late share, correlations, bands and rule evidence use pre-mail predictions only; backtests are counted apart (`coverage.backtests`). The record's "backtest, not pre-mail" label follows `parts.context`.
- Promo record: six tabs (Breakdown, Copy factors, Review, Versions & drafts, Results, More). More holds Documents, Package, Copy, Details, Training (read-only) and History with anchors; old `?tab=` links redirect there. "Scoring not configured" shows once, in the Prediction card.
- The `promo-model.brain` job writes a platform audit entry (counts only) on scheduled runs.
