# Promo model testbed

> **In PubCommand:** this pack lives in `tools/promo-model/testbed/`. `inputs/promo_key_map.csv` and `inputs/study_sets/` were moved to `results_only/` to keep results apart from reader inputs. See `tools/promo-model/README.md`.

Start with `SUMMARY.md` (plain-language overview), then `MODEL_SPEC.md` (build spec). To test other reader models, follow `CLAUDE_CODE_INSTRUCTIONS.md`.

Built 30 Nov 2026 from `promo-analyzer-handoff-core.zip`. Purpose: one fixed, fair test that any proposed promo model has to pass before it is trusted.

## What is here

- `matched_promos.csv`: 191 promos that have full copy (1,500+ words), a results row with 10,000+ views, and, for 162 of them, a run date. 161 come from the Promo Catalog and 30 from analysed promos. `result_rank` is the promo's rank among all sheet rows above the floor in its bucket (orders for front-end, revenue for monetization), from 0 to 1. `split` is `test` for run dates from 1 Oct 2025 (68 promos) and `train` otherwise (123).
- `build_matches.py`: how catalog notes and analysed promos were matched to results rows by creative code.
- `run_test.py`: the pre-declared test. Fixed features and models, a time split and a product-grouped 5-fold check.
- `stress_test.py`: other cut dates, a shuffled-label test, and what the text model keys on.

Paths inside the scripts point at the unpacked handoff folder and need editing to run elsewhere.

## Rules of the test

1. Train only on promos dated before the cut (or undated). Test only on promos dated on or after it.
2. Nothing fitted on test promos, including text vocabularies.
3. Report rank correlation with a resampled 95% range, the average miss, and the same numbers for two simple guesses: the average, and the product's past average.
4. Declare models and features before running. Report every model tried.

## Results so far (result rank, cut 1 Oct 2025, 68 test promos)

| Model | Rank correlation | 95% range |
| --- | --- | --- |
| Product's past average | +0.16 | -0.07 to +0.39 |
| Counted text features (deadlines, dollar figures, guarantee words and 20 others) | -0.03 | -0.26 to +0.20 |
| Word patterns (TF-IDF, 20 components, ridge) | +0.27 | +0.05 to +0.48 |
| All combined | +0.06 | -0.16 to +0.28 |

Word patterns across five cut dates: +0.30, +0.31, +0.27, +0.24, +0.35. Shuffled-label test at the main cut: 2.2% of shuffles match or beat +0.27. Average miss 2.44 points on a 1 to 10 scale against 2.50 for guessing the average. The model leans on expert, house and topic words, and on HTML residue in some catalog files, which should be stripped before reuse.

No model predicted conversion rate on the time split (best +0.02).

## Next test to run

Blind LLM copy readings (checkable questions, no results in context) for all 191 promos, then the same split. Keep the LLM layer only if it adds to the word-pattern model on the 68 test promos.

## Cautions

- Matching by code is automatic. It was checked against 24 TPU and PSU promos the publisher had filed as Winning, Average or Under: their average ranks are 0.88, 0.66 and 0.35.
- Four models and four targets were tried, so +0.27 is promising, not proof.
- Results are lifetime totals. Recent promos may still be growing.

## Update: daily results added (30 Nov 2026)

Built from the 18 "All-Time Zambezi" daily files: 760,804 rows, 1 Jan 2022 to 27 Nov 2026.

New files:

- `promo_daily_summary.csv`: one row per creative code. Launch date (first day with an order), official type, orders in the first 1, 3, 7, 14 and 30 days, orders and sales for days 8 to 90, 90-day and lifetime totals, share of orders from outside lists.
- `matched_promos_v2.csv`: the rebuilt copy testbed. 161 promos with copy, a launch date after 15 Jan 2022 and 90 days of follow-up. `rank90` is the 90-day result rank within front-end or back-end.
- `version_pairs.csv`: 1,354 pairs of page versions of the same promo that sold on the same list on the same days, with 100+ combined orders.
- `load_daily.py`, `early.py`, `model2.py`, `addcheck.py`, `splits.py`: the scripts behind the numbers below.

Results:

| Test | Front-end | Back-end |
| --- | --- | --- |
| First 7 days of orders vs days 8 to 90, all promos | +0.71 (n=511) | +0.67 (n=635) |
| Same, promos launched from 1 Oct 2025 only | +0.47 (n=128) | +0.58 (n=127) |
| First 30 days vs days 31 to 180 | +0.85 | +0.71 |
| Word-pattern copy model vs 90-day rank, five cut dates | +0.40 to +0.62, both types pooled (n=161) | |

The copy model is close to a house average (+0.45 to +0.53). Inside the Oxford group alone it scores +0.27 to +0.41, against +0.10 to +0.20 for the product average.

Cautions: the daily files have orders and sales but no views, so version pairs assume traffic was split evenly; many lopsided pairs are different funnel stages, not copy tests. Launch date is the first day with an order.

## Update 2: all-time sheet with views added (30 Nov 2026)

The all-time sheet arrived cut off at 50,000 rows, sorted by orders; its smallest row has 5 orders. It joins to the daily files on the IRIS link (order totals agree, correlation 0.998) and covers 85% of daily orders. IRIS ids are sequential in time (0.999 with first sale date).

New files:

- `promo_same_list_conversion.csv`: each promo's conversion rate with the effect of the list removed (`conv_adj`, log scale), from 7,309 links with 5,000+ views.
- `version_pairs_with_views.csv`: 1,803 pairs of page versions of the same promo on the same list with overlapping dates and views on both.
- `copy_wanted_oxford_promos.csv`: Oxford group promos ranked by how useful their copy would be, with a link to the top page.
- `copy_wanted_version_tests.csv`: lead and headline tests with roughly even traffic, with both versions' conversion and links. The copy of these versions is what the version learner trains on.

Results:

- Across links, the list explains 55% of the variation in conversion, the promo 20%, both together 63%. A promo one standard deviation better converts 1.41 times as well on the same list; a list one standard deviation better, 1.79 times.
- 735 version pairs had views split no worse than 65/35. 259 have a clear winner (p<0.01), with a median lift of 88%. Lead tests: 146 pairs, median lift 37%. Headline tests: 65 pairs, median lift 14%.
- Early conversion adds nothing to early orders for predicting days 8 to 90.
- Existing evaluations vs same-list conversion (37 promos): first score +0.15, range -0.17 to +0.45. Word-pattern model vs same-list conversion (60 promos): -0.04 to -0.22, ranges include zero. Neither is established; both samples are small.

## Update 3: copy-only models on a copy-controlled target (30 Nov 2026)

- `promo_same_list_pull.csv`: 908 promos scored on how they sold in their first 30 days on each list against other promos on the same lists (orders for front-end, sales for back-end). Split-half reliability 0.85 front-end, 0.87 back-end.
- `copy_model_set_158.csv`: the 158 promos with both copy and a pull score, with 40 construction features.
- `pull.py`, `copymodel.py`: target and models.

Rank correlation with pull rank on promos launched after each cut date (test sizes 87, 69, 58, 47, 33):

| Model | Mean | Lowest | Highest |
| --- | --- | --- | --- |
| Lead only, first 700 words, word patterns | +0.46 | +0.39 | +0.64 |
| Whole promo, word patterns | +0.43 | +0.33 | +0.64 |
| Blend of four | +0.38 | +0.30 | +0.55 |
| Patterns + construction features | +0.35 | +0.19 | +0.52 |
| Construction features (40) | +0.28 | +0.07 | +0.42 |
| Close only, last 1,200 words | +0.07 | +0.05 | +0.14 |
| Baseline: product's past average | +0.48 | +0.31 | +0.56 |
| Baseline: house average | +0.39 | +0.34 | +0.46 |

Within the same product, no model separates stronger from weaker promos (+0.01, range -0.15 to +0.18, 128 promos in 18 products).

## Update 4: lessons from eleven copywriting and persuasion books (30 Nov 2026)

- `book_lesson_features_158.csv`: 74 counted traits per promo, prefixed by source (H Gary Halbert, B Bond Halbert, M Makepeace, C Carlton, Ci Cialdini, P Pre-Suasion opener, E Albuquerque).
- `book_lesson_feature_links.csv`: each trait's rank correlation with pull, across all promos and within the same product.
- `lessons.py`: features and tests.

Mean rank correlation with pull rank across five cut dates: book lessons alone +0.43 (random forest) and +0.36 (ridge); lead word patterns +0.46; lead + whole patterns + lessons averaged +0.50 (range +0.42 to +0.65); product average +0.48. Shuffle test for the lessons model at the Oct 2025 cut: 1 in 200. Within product on unseen products: -0.04 (range -0.22 to +0.14, n=128).

## Update 5: cleaned copy, blind reading (30 Nov 2026)

- CORRECTION: catalog-note headers (file path, product code, staff names) were leaking into the copy text.
  `clean()` in copymodel.py now strips them. Earlier figures of +0.46 (lead-only) and "signal is in the lead"
  were artifacts. Clean: lead-only word patterns +0.24, whole promo +0.39, counted book lessons (trees) +0.45.
- blind_leads.txt: first ~170 words of each of the 158 promos, shuffled, names/results hidden.
- ratings.txt: one reader's blind ratings (n NEW ONE HOOK SPEC EVENT EMO CRED BIG TOPIC TYPE FMT GUT).
  TYPE: O offer, P promise, R problem-solution, S secret, C proclamation, T story.
  FMT: L letter, V video/interview script, E live event, X not a lead (legal note, order page, upsell).
  The reader recognised roughly 1 in 10 promos, so it is not perfectly blind.
- blind_lead_reading_158.csv: ratings joined to each promo and its pull rank.
- reading.py: the test. Reading + counted lessons, rank-averaged: +0.50 mean over five cuts.
  Within product: overall rating +0.30 [0.12, 0.46], n=128.
- Run scripts with `python3 -I`. Paths inside them point at /home/claude and need editing.
- NOTE: copy_model_set_158.csv was built before the header-note fix; its counted construction columns may be slightly off. Re-derive them with copymodel.py. book_lesson_features_158.csv and blind_lead_reading_158.csv are from cleaned copy.

## Update 6: full blind AI reading (30 Nov 2026)

- RUBRIC.md: the 50 fixed questions given to 20 independent AI readers (about 8 full promos each, no results access).
- full_blind_reading_raw.jsonl / full_blind_reading_158.csv: their answers (raw, and joined to pull rank).
- fullread.py: the test. hubcmp.py: comparison with OxfordHub scores and the front-end/back-end split.
- Best copy-only: full reading (ridge) + lead reading (trees) + counted lessons (trees), rank-averaged: +0.53 mean
  over five cuts (0.49 to 0.61). With product average: +0.59. Ridge vs trees for the reading was chosen after
  seeing both, so discount to about 0.45-0.50.
- Within product: 15 of 63 answers at p<.05 (hook +0.33, new +0.30, Four U's +0.28, lead fit +0.25, one belief +0.24).
- Readers' overall score: front-end +0.38, back-end -0.03.

## Update 7: learned questions, timeliness, head-to-head (30 Nov 2026)

- learned_questions/: questions proposed by three readers who studied winners/losers launched BEFORE 2025-07-01 only.
- RUBRIC2.md: the 24 construction + 6 timeliness questions scored blind on lead+close excerpts with launch month shown.
- RUBRIC_H2H.md + head_to_head_rankings.json: judges ranked all promos for one product, best to worst.
- round2_reading_158.csv: answers + head-to-head rank joined to pull rank. round2.py / round2b.py: the tests.
- Copy only (all answers with FE/BE interaction, ridge; + lead reading trees + counted lessons trees, rank-averaged):
  +0.57 mean over five cuts (0.51 to 0.64); +0.58 on the four cuts after the study period.
- + product average +0.60; + head-to-head +0.62. Head-to-head within product: +0.32 [0.14, 0.48], n=128.
- About forty models compared in total; discount the best copy-only figure to roughly 0.50-0.55.

## Update 8: inputs folder (30 Nov 2026)

`inputs/` now holds what the scripts read, so the tests can be re-run without my workspace:
- promo_copy_full/promo_NNN.txt: cleaned full copy of the 158 promos (13 very long ones have the middle cut).
- promo_copy_excerpts/promo_NNN.txt: launch month, offer type, first ~1800 and last ~900 words (round 2 and head-to-head input).
- promo_key_map.csv: promo file number -> creative key, product, bucket, launch date, pull, pull_rank, row number in the *_158.csv files, and number in blind_leads.txt. KEEP THIS AWAY FROM READER AGENTS: it holds results.
- batches.json, groups.json, h2h_packs.json: which promos each reader/judge got.
- study_sets/: the labelled winner/loser packs (launches before 2025-07-01) used to propose the learned questions.
- pull, code_summary, publisher_code_map, oxfordhub_analysed_join: as .pkl (pandas) and .csv. matched.json: copy-file to code matches.
- BIL_LAUNCH_1_transcript.txt + BIL_LAUNCH_1_blind_readings.jsonl: the new out-of-sample promo and its two blind readings.

NOT included (too large or already held elsewhere):
- The raw daily sales files (760,804 rows, ~280 MB): use the original 18 daily exports. Needed only to rebuild pull scores (load_daily.py, pull.py); the pull scores themselves are included.
- The raw OxfordHub handoff (promo-analyzer-handoff-core.zip): needed only to re-clean copy from the catalog notes (copymodel.py); the cleaned copy is included.
- The all-time results sheet and the 11 books / black book PDFs.

## Update 9: mail dates and market conditions (30 Nov 2026)

- inputs/creative_code_mail_dates.csv: earliest and latest "Month(Promo Mail Date)" per creative code, first sale date, gap in days (load2.py).
- inputs/market_monthly.csv: S&P 500 monthly % moves (from the web; Jan values for 2022-2025 from memory) with trailing 1/3/6/12-month returns and drawdown.
- RUBRIC3.md + timeliness_reread_158.csv: timeliness re-read with mail month and market facts shown. timing.py: the test.
- Result: no gain (+0.61 vs +0.62). For 33 of 158 promos the earliest mail month differs from first-sale month; in at least 8
  the copy on file is a later version than the first mailing. Use the mail month of the promo-code version the copy belongs to.
- 93 of 781 scored promos first sell >60 days after earliest mail month (re-runs); they pull worse and should be flagged or dropped from training.
