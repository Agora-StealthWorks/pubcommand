---
title: "Playground screening checks real results"
date: 2026-12-01
summary: "Screening runs in the Promo Model Playground now show a rough \"Matches real results\" number: how well a reader's answers put already-tested promos in the order they really sold, next to our current reader's number. The full test's main number is now called \"Predicts real results (five-period test)\"."
apps: [console, promo-studio]
---

- **Matches real results** (screening table, `playground/score.ts#realResultsMatch`, `playground/run.ts#realResultsFor`):
  only the sample's promos with a measured same-list pull (`promo_pulls`, kind `current`, source `reporting` or
  `testbed`). Each is scored with the run's model version's fixed weights (`scorePromo`, no refit) from the run's
  answers and from the production reader's stored answers (the yardstick); Spearman of each with the actual pull rank,
  shown as "0.41 (n=18)" with the current reader's number under it and a 90% seeded bootstrap range
  (`stats.ts#bootstrapSpearman`) in the ⓘ. Greyed out below 15 promos (`REAL_RESULTS_MIN_N`). A note says it is rough:
  20 promos are too few and these promos helped train the model.
- **Where it is computed.** The job stores it in the screening results after every reading is in. Finished runs
  scored before this change get it on page load from their stored answers (`withRealResults`: one pull query, nothing
  saved, no paid call). Results never reach a reader: scoring is server-side after reading; the firewall test is unchanged.
- **Labels.** The leaderboard's main number is **Predicts real results (five-period test)** (also on phone cards);
  Copy only and the by-reading column follow the same wording.
- Tests: `playground/real-results.test.ts` (bootstrap, threshold, fixed-weight scoring of stored answers) and
  `playground/run.test.ts` (from stored answers with current pulls, and the page-load fill).
