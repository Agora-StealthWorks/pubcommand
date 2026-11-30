# Promo copy model: build spec (v1, 30 Nov 2026)

Hand-off for Claude Code. This describes the model exactly as tested, how to reproduce the numbers from the files in this folder, and what to build for production.

**Confidential.** Revenue and order figures are internal Agora numbers. Do not share this pack outside the company.

## 1. What the model does

Given the copy of a long-form promo (sales letter or VSL script) before it mails, predict how it will sell relative to other promos sent to the same lists. Output is a rank between 0 and 1 (`pull_rank`), shown to users as a low / middle / high band.

Tested result on promos the model never saw (train on promos launched before a cut date, predict those launched after; five cut dates; Spearman rank correlation with actual `pull_rank`):

| Model | Mean | Min | Max | Front-end | Back-end |
|---|---|---|---|---|---|
| A. Copy score only | +0.57 | +0.51 | +0.64 | +0.49 | +0.44 |
| B. Product average only (baseline) | +0.48 | +0.31 | +0.56 | +0.42 | +0.20 |
| C. Copy + product average + head-to-head (the model) | +0.62 | +0.59 | +0.63 | +0.56 | +0.44 |

About forty model variants were compared on the same 158 promos, so the best ones are somewhat optimistic. Treat A as roughly +0.50 to +0.55. The first job in production is to confirm these on promos launched after 27 Nov 2026.

## 2. The target: same-list pull

Script: `pull.py`. Output: `promo_same_list_pull.csv` (908 promos).

- Source: daily sales rows (item, affiliate, pub_type, day, code, vendor, orders, sales).
- Unit: one (promo code, vendor/list) pair, summed over the pair's first 30 days.
- Measure: log(orders) for front-end (`pub_type` FRONTEND), log(sales) for back-end.
- Model: two-way additive, `log(measure) = list effect + promo effect`, fitted by alternating shrinkage means (shrinkage k=2). Keep vendors with at least 8 promos and promos with at least 3 lists.
- `pull` = the promo effect. `pull_rank` = its percentile within its bucket (front-end or back-end).
- Reliability: split the lists in two, score twice, correlation 0.85 front-end / 0.87 back-end. That is the ceiling for any predictor.
- Rulings from the publisher that this follows: front-end judged on orders, back-end on sales; reach is earned and is not removed; labels are frozen at measurement.

## 3. The data set

- 158 promos have both copy and a pull score (81 front-end, 77 back-end; 135 Oxford group, 16 Paradigm, 7 Banyan Hill), launched Jan 2022 to Oct 2026.
- "Product" = first 3 characters of the creative key (for example `AWN`, `TPU`, `PSU`).
- Copy cleaning (`clean()` in `copymodel.py`): strip front-matter, catalog header lines, file paths, HTML, image tags and URLs. **This matters.** Header notes leaked the product code into an earlier version and inflated a lead-only model from +0.24 to +0.46.
- 750 more promos have a pull score and no copy. Getting that copy is the largest remaining lever.

## 4. Part 1: the copy score

Four sub-models, each producing a score per promo, combined by rank-averaging (rank each sub-model's predictions over the promos being scored, then add the ranks with equal weight).

### 4a. Full blind reading (round 1)
- Instructions: `RUBRIC.md`. An LLM reads the entire promo and answers 50 fixed questions (0 to 3 scales, a few categories, two 1 to 10 overall scores).
- The reader must have no access to results, product codes, file names or any sales data. Reader agents were run in batches of about 8 promos, about 75,000 words per batch.
- Promos over 14,000 words: first 9,000 + last 5,000 words.
- Raw answers: `full_blind_reading_raw.jsonl`. Joined: `full_blind_reading_158.csv`.
- Features: all numeric answers; one-hot for `kind`, `format`, `lead_type`, `emotion` (levels with at least 6 promos); `is_backend`.
- Model: `StandardScaler` then `RidgeCV(alphas=np.logspace(0,4,9))`, target `pull_rank`.

### 4b. Second blind reading (round 2): learned questions + timeliness
- Instructions: `RUBRIC2.md`. The reader sees launch month, offer type, the first ~1,800 words and the last ~900 words.
- 24 construction questions (`x_*`) proposed by readers who studied winners and losers launched before 2025-07-01 only (`learned_questions/`), 6 timeliness questions (`t_*`, `timely`) judged as of the launch month, and `overall2`.
- Raw answers: `round2_reading_raw.jsonl`. Joined: `round2_reading_158.csv`.
- Features: all `x_*`, `t_*`, `timely`, `overall2`, `is_backend`, **plus each `x_*` and `t_*` multiplied by `is_backend`** (so back-end promos get their own weights).
- Model: same ridge as 4a.
- Timeliness note: readers only know the world up to mid-2026. In production, give the reader a web search tool and ask the timeliness questions as of today.

### 4c. Lead reading
- A reader sees only the first ~170 words and rates: new, one idea, hook, specific, dated event, emotion, credibility, big idea, topical (each 0 to 3); lead type (offer, promise, problem-solution, secret, proclamation, story); format; overall 1 to 10.
- In the test this was done by one reader (`ratings.txt`, `blind_leads.txt`, `blind_lead_reading_158.csv`). In production use an LLM reader with the same items.
- Features: the nine scores, their sum, overall, one-hot type and format, `is_backend`.
- Model: `RandomForestRegressor(n_estimators=500, min_samples_leaf=4, max_features=0.33, random_state=0)`.

### 4d. Counted book lessons
- 74 traits computed from the text by `lessons()` in `lessons.py` (sentence and paragraph length, "you" rate, subheads, fear and gain words, named sources, guarantee length, influence-principle word lists, the ten reader questions and their order, and so on). No LLM needed.
- Output: `book_lesson_features_158.csv`.
- Model: same random forest as 4c.

### Copy score = rank(4a) + rank(4b) + rank(4c) + rank(4d)

This variant is `COPY v3b` in `round2b.py` (+0.54 alone). A close variant, `COPY v3`, puts all 4a and 4b answers into one ridge with a back-end interaction on every answer and scores +0.57 alone. Both are in `round2b.py`; test both in production.

## 5. Part 2: product average

`grp_mean()` in `lessons.py`. For each promo, the mean `pull_rank` of earlier promos with the same product code, shrunk toward the overall mean with k=3:

```
(sum of product's past pull_rank + 3 * overall_mean) / (count + 3)
```

A new product gets the overall mean. Uses only promos launched before the one being scored.

## 6. Part 3: head-to-head ranking

- Instructions: `RUBRIC_H2H.md`. A judge LLM receives the lead-and-close excerpts for all promos of one product (launch month shown) and ranks them from expected best seller to worst. No results access.
- Output: `head_to_head_rankings.json`. Convert each rank to a percentile within its group, `h = 1 - position/(N-1)`, then centre: `hc = h - 0.5`. Promos with no group (fewer than 3 promos for the product) get `hc = 0`.
- Within the same product, `h` correlates with actual results at +0.32 (95% range +0.14 to +0.48, n=128).
- Combine with product average by linear regression fitted on training promos: `pull_rank ~ product_mean + hc`. (Coefficients at the Oct-2025 cut: 0.63 and 0.23.) Call the prediction `ph`.
- In production: when a new draft arrives, rank it against that product's past promos (and against alternative drafts and leads) in one judge call.

## 7. Final score

```
final = [rank(4a) + rank(4b) + rank(4c) + rank(4d)]   # copy, 4 parts
        + 2 * rank(product_average)
        + 2 * rank(ph)                                 # product average + head-to-head
```

Ranks are taken over the set of promos being scored. For a single new promo in production, convert each part to a percentile against the stored training-set predictions instead, then apply the same weights. The weights were fixed in advance, not tuned. Do not hand-tune them; if you learn weights, do it with ridge and only once there are at least 80 to 100 matched promos per bucket.

Fallbacks: new product, no group to rank against → copy score only. No launch date → skip the timeliness questions.

## 8. How it was tested (reproduce this first)

- Cut dates: 2025-01-01, 2025-07-01, 2025-10-01, 2026-01-01, 2026-04-01. Train on launches before the cut, test on launches on or after it. Test sizes: 87, 69, 58, 47, 33.
- Metric: Spearman correlation with `pull_rank`; bootstrap 95% range (2,000 resamples); also front-end and back-end separately.
- Within-product check: subtract each product's mean from both prediction and target (products with at least 3 promos, n=128).
- The learned questions in 4b came from promos launched before 2025-07-01, so the four later cuts are the clean test for them (+0.58 for COPY v3).
- Scripts, in run order: `pull.py` → `copymodel.py` → `lessons.py` → `reading.py` → `fullread.py` → `round2.py` → `round2b.py`. They contain hard-coded `/home/claude/...` paths that need changing. Run with `python3 -I`.

## 9. What held up and what did not

Use these as the first rules to show writers, each still to be confirmed on new promos.

Held, within the same product (two independent readings agree):
- A hook in the lead (+0.33), a lead that feels new (+0.30), headline on the Four U's (+0.28), lead type fits reader awareness (+0.25), one belief (+0.24), an open loop (+0.23), one idea (+0.23).

Held on later promos (learned questions):
- Brand-new service or top tier, not a re-offer (+0.41); access to powerful people (+0.36); a counted set of specific picks about to move (+0.23); one definite pick handed over (+0.16, and +0.22 within product); interest in the topic rising at launch (+0.25).

Back-end specific:
- Hurts: teach-yourself or academy framing (-0.42), win-count guarantee (-0.36), effort asked of the reader (-0.28), percent-gain headline (-0.25). Helps: plain share-buying (+0.27).

Did not hold: lead type by itself; proof, offer, guarantee and call-to-action scores within a product; "headline leads with size of a money pool" (reversed, -0.20); "asset class hidden behind a new name" (reversed, -0.18).

## 10. Known limits

- 158 promos, 85% from one publisher group.
- A promo runs a median of 7 page versions and the largest carries a median 46% of orders; many copy files hold several headlines or leads. The model matches one lead to a blended result. Scoring each lead version against its own results is the next structural fix (`version_pairs_with_views.csv`, `copy_wanted_version_tests.csv`).
- Readers are an LLM; a few promos were recognised (3 flagged in round 1).
- Organisation file-size growth was not available. A stand-in (front-end orders in the prior 90 days) related to back-end sales only weakly (+0.11 to +0.16).
- One recent back-end launch (BIL LAUNCH - 1, reported $4.1M in four days) was scored 7 of 10 overall by two blind readers, about the 72nd percentile for back-end. Its same-list pull is not yet computable. Use it as the first out-of-sample check.

## 11. Build order for production

1. Reproduce the table in section 1 from the files here.
2. Wire the three reader calls (`RUBRIC.md`, `RUBRIC2.md` with web search for timeliness, lead reading) and the judge call (`RUBRIC_H2H.md`) as API calls with no access to results. Store every answer with rubric version and model version.
3. Run each reader twice and average; measure agreement between runs.
4. Refit on all 158, score new promos before launch, freeze the score, and compare with `pull_rank` once 30 days of sales are in.
5. Add copy for the 750 scored promos that lack it and re-run section 8.
6. Build the lead-version data set and train a version-level ranker.
7. Code computes the score. The LLM only answers questions; it never sees results and never outputs the final score.

## 12. Files: what is in this pack and what is not

Everything needed to re-run the model tests in section 8 is in this folder. See `README.md` (updates 1 to 8) for a file-by-file list.

In `inputs/`:
- `promo_copy_full/promo_NNN.txt`: cleaned full copy of the 158 promos (input to `RUBRIC.md` readers).
- `promo_copy_excerpts/promo_NNN.txt`: launch month, offer type, first ~1,800 and last ~900 words (input to `RUBRIC2.md` readers and `RUBRIC_H2H.md` judges).
- `promo_key_map.csv`: promo file number → creative key, product, bucket, launch date, `pull`, `pull_rank`, row number in the `*_158.csv` files, number in `blind_leads.txt`. **Holds results. Never give it to a reader or judge agent.**
- `batches.json`, `groups.json`, `h2h_packs.json`: which promos each reader and judge received.
- `study_sets/`: labelled winner and loser packs (launches before 2025-07-01) used to propose the learned questions. Also holds results.
- `pull`, `code_summary`, `publisher_code_map`, `oxfordhub_analysed_join` as `.pkl` and `.csv`; `matched.json` (copy file → creative code).
- `BIL_LAUNCH_1_transcript.txt`, `BIL_LAUNCH_1_blind_readings.jsonl`: the first out-of-sample promo.

Not in this pack. Ask the publisher for these only if you need to rebuild from raw:
- **`promo-analyzer-handoff-core.zip` (the OxfordHub handoff, about 20 MB, 1,395 files).** It holds the existing analyzer's code, the knowledge vault with the raw Promo Catalog and Source Copy notes, and the live data (`reviews.json`, `performance.json`, `learning-kb.json`). `copymodel.py` reads the catalog and source-copy notes from it to produce the cleaned copy. You need it to (a) re-clean copy from the original notes, (b) add promos beyond these 158, or (c) integrate this model into the existing OxfordHub analyzer. The existing analyzer fed outcome knowledge into its scoring prompt; do not reuse its stored scores as training labels.
- **The raw daily sales exports** (18 files, 760,804 rows, about 280 MB). `load_daily.py` and `pull.py` read them to compute pull scores. The finished scores are in `promo_same_list_pull.csv`.
- **The all-time results sheet** (used only for the conversion and version-test figures).
- **The eleven copywriting books and the Agora black book** (source of the question bank; the questions themselves are in the rubrics).

## 13. Mail dates and market conditions (added after v1)

The daily files now carry `Month(Promo Mail Date)`. Publisher's rule: at creative-code level, use the earliest mail month. Files: `inputs/creative_code_mail_dates.csv`, `inputs/market_monthly.csv`, `RUBRIC3.md`, `timeliness_reread_158.csv`, `load2.py`, `timing.py`.

What was found:
- The model in section 7 is unchanged. A timeliness re-read using the earliest mail month plus S&P 500 facts for that month did not improve it (+0.61 with it, +0.62 without).
- For 125 of the 158 promos the earliest mail month equals the first-sale month used in sections 4b and 8. For the other 33 it differs, and in at least 8 the copy on file describes events later than the earliest mail month, so the copy is a later version. On those 33, timeliness judged at the earliest mail month correlated +0.02 with results, against +0.24 at the first-sale month.
- **Do this:** tie each copy file to its Promo Code and use that promo code's mail month for timeliness. Fall back to the first-sale date when the copy contains dates later than the mail month.
- **Flag re-runs:** 93 of 781 scored promos first sell more than 60 days after their earliest mail month (29 more than a year). They pull worse (mean `pull_rank` 0.40 against 0.51 fresh front-end, 0.63 fresh back-end). Exclude them from training or add a `is_rerun` feature.
- S&P 500 direction alone (prior 1, 3, 12 months) does not predict pull: about 0 front-end, +0.09 to +0.13 back-end, n=682. The S&P table was taken from the web; January values for 2022 to 2025 were filled from memory and should be re-pulled from a data source.
- Timing answers that did carry signal: back-end, a real scheduled catalyst (+0.29), pitch fits market mood (+0.26), contrarian to the mood (-0.23); front-end, "what readers most wanted that month" (+0.26).
- Not yet built: a monthly market-and-news brief (main stories, what was rising, what newsletters were already pitching) given to the timeliness reader. In production, give that reader live web search.

No LLM other than Claude was used anywhere in these tests. Jev was not used. If Jev takes over the scored questions, first compare its answers with the stored Claude answers on these 158 promos; note Jev's 60,000-character input limit, which the full-promo reading exceeds.
