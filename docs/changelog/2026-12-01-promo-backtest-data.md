---
title: "Promo Model: Promo Backtest Data"
date: 2026-12-01
summary: The Promo Model page now shows how well the model's scores match real results for promos that had already run, like the testbed, copy imports and VidRipper captures. Before, it only counted promos scored before they mailed.
apps: [promo-studio, console]
---

- New section **Promo Backtest Data** on the console's Promo Model → Tracking tab (`/promo-model`).
- Promos scored after they ran (backtests and late scorings) are joined at read time to their code's frozen 30-day result rank (`promo_pulls`, `frozen30`, `reporting`). `features/promo-model/past-results.ts` (pure) and `loadPastResults` in `run-brain.ts`.
- Per model version: **not used to build the model** (outside the training corpus, the fair number) and **used to build the model** (training corpus, flatters the model). Spearman correlation with a bootstrap 95% range, overall, front-end, back-end and copy score alone; band averages; counts by where the promos came from.
- One scoring per code per version (the latest); re-runs left out; shown from 10 promos, labelled a small sample under 30.
- Nothing changes in the live tracking, alarms or Brain notes; `promo_predictions.pull_rank` is still filled only for pre-mail predictions. Readers stay blind. Console only, ranks and correlations only (never revenue).
