---
title: BrainChat and AI agents read promos through the Promo Model
date: 2026-12-01
summary: When you ask BrainChat or an AI agent about promos, it now answers with the Promo Model's prediction and how each promo really sold against other promos sent to the same lists. The old 1-10 score is retired and only shown, labelled, when you ask for it.
apps: [promo-studio, ai-agents, brain-chat]
---

- `promo_search`, `promo_get`, `promo_results` and `promo_best_performers` (`apps/web/src/features/agents/insight-tools.ts`) now read Promo Model v1 data instead of `effectivenessScore`, `isBestPerformer` and the 8 sub-scores:
  - `promo_search` rows carry `predicted` (band, percentile, `pre_mail`/`backtest`), `results_tier` (from the same-list pull rank) and `mail_month`; `legacy_score` / `legacy_best_performer` only when present.
  - `promo_get` returns the breakdown, prediction (parts, context, late, model version), `results` from the current `promo_pulls` row, the top 8 held copy factors that moved it, versions and codes; IRIS rows as `iris_results`; `legacy_review` only for analyses that still have a scorecard.
  - `promo_results` takes `source` `pull` (default) | `iris` | `both`.
  - `promo_best_performers` ranks Top 10% and Upper results by pull rank, then predicted High with no result yet; old stars as `legacy_starred`.
- Merged duplicates are left out everywhere; a merged promo's `promo_get` points to the survivor. No Reporting sales money is returned.
- Rows come from the Promo Directory (`brandDirectoryRows`, which now also carries the pull and prediction percentile); shared shaping in `features/agents/promo-model-json.ts`, also used by `promo_model_get`.
- BrainChat's system prompt, router question and activity labels describe the new data.
