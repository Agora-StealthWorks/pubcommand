---
title: Promo Model v1.2 scores new promos
date: 2026-12-01
summary: New promos are now scored with Promo Model v1.2. It ignores things that only show how a video's transcript was typed, like bullets, capital letters and "…", and tested just as well. Predictions made before today keep model v1 and do not change.
apps: [promo-studio, console]
---

- **What changed.** v1.2 is v1 refitted with the same procedure, same readings, fits, settings and weights, without 16 counted traits (part 4d) that measure how a transcript was typed: `B_allcaps`, `B_bullets`, `B_ellipses`, `B_subheads`, `B_parens`, `B_exclaims`, `B_commas_per_sent`, `H_one_line_paras`, `H_para_len`, `M_bullet_fascinations`, `H_sent_len`, `H_long_sent_share`, `H_short_sent_share`, `B_transitions`, `B_questions`, `E_questions_answered`. Approved by Stephen.
- **Five-period test** (`tools/promo-model/reproduce.py`, forest seed 0 as shipped): final +0.614 (v1 +0.618), copy +0.543 (+0.539), product average +0.479 (same), counted traits alone +0.482 (+0.445), front-end final +0.549 (+0.558), back-end final +0.446 (+0.435). Over forest seeds 0 to 4 the final means are +0.616 and +0.615, so the gap is noise.
- **Naming.** `v1.1` already names the tested, never-shipped refit on the production reader's answers (`reader-compare/RESULTS.md` Part 3), so this release is `v1.2`.
- **Files.** `modules/promo-studio/model/artifacts/v1.2.json` (with `droppedTraits` and a `validation` block holding the five-period numbers) and `fixtures/score-parity-v1.2.json`. `tools/promo-model/common.py` has `MODEL_VERSIONS` and `backtest()`, shared by `reproduce.py` (`--version`, `--seeds`, `--json`) and `export_v1.py --version v1.2`.
- **Scoring.** `PRODUCTION_MODEL_VERSION` is `v1.2`. `scorePromo` already reads each part's features by name, so it needs no special case; it now refuses an artifact that lists a dropped trait as a feature. v1 scoring is unchanged (parity tests).
- **Frozen predictions.** Existing predictions keep `model_version` `v1`. A review, draft or other automatic run skips copy that already has a prediction from any version; the advisory lock is now per promo and copy (no longer per model version), so a v1 prediction is joined by a v1.2 one only through **Score now**, which adds a row. The database trigger still refuses any change to a prediction.
- **Registry.** On boot `ensureModelVersions()` (`features/promo-model/versions.ts`) registers v1 and v1.2 in `promo_model_versions`, makes v1.2 production (v1 becomes `retired`), adds v1's front-end and back-end numbers to its metrics, and records the change once in `promo_model_experiments` (hypothesis, numbers, `adopted`). Audited as `promo_model.version_registered`, `promo_model.version_promoted` and `promo_model.experiment_recorded`.
- **Tracking.** The console Promo Model page and the monthly tracking note group live results by model version, each next to its own five-period baseline. The model card note has a Versions section.
- **Promo record.** The copy factors hide all 16 traits (10 were hidden before), and the Copy part says how many counted traits its version read (74 for v1, 58 for v1.2).
