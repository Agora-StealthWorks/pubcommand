# Instructions for Claude Code: reader-model comparison test

You are picking up a promo copy model. Read `SUMMARY.md` first, then `MODEL_SPEC.md`. This file tells you how to run one specific test: does another reader model (Gemini, Jev, a cheaper model) do as well as, or add to, the Claude readings the model was built on?

**Confidential.** This folder holds internal Agora sales figures and promo copy. Do not commit it to a public repo or send it anywhere except the model APIs named below.

## Keys you need

| Key | Needed for | Required? |
|---|---|---|
| `OPENROUTER_API_KEY` | Any non-Claude reader reached through OpenRouter (Gemini, MiMo, etc.) | Yes, for those models |
| Jev key (ask the publisher for the variable name and endpoint) | Jev readings | Only if testing Jev |
| None | Reproducing the baseline, and the comparison script itself | No key needed |

Rules for keys:
- Ask the user to set each key as an environment variable in the terminal (`export OPENROUTER_API_KEY=...`). Do not ask them to paste it into chat.
- Never write a key into a file, a script, a commit, a log line or your replies.
- Before spending money, tell the user the planned number of calls and a rough cost, and wait for a yes.

## Step 0: set up

1. Unzip the pack. Work inside `testbed/`.
2. Python 3 with numpy, pandas, scipy, scikit-learn.
3. Do not open `inputs/promo_key_map.csv` or `inputs/study_sets/` in any process that also builds a reader prompt. They hold results.

## Step 1: confirm the baseline (no key, 1 minute)

```
cd model_compare
python3 compare_reader.py ../round2_reading_raw.jsonl --rubric 2
python3 compare_reader.py ../full_blind_reading_raw.jsonl --rubric 1
```

Feeding Claude's own answers back in must show agreement +1.00 and these means: rubric 2 `+0.39`, rubric 1 `+0.44`. If you get those, the test harness works on your machine.

## Step 2: get answers from the other model

Start with **rubric 2** (lead-and-close excerpts, about 2,700 words per promo, 158 promos). It is cheap and fits every model's input limit.

1. Open `run_reader_openrouter.py`. It is an **untested sketch**. Check the endpoint URL, request body and model id against OpenRouter's current documentation, and fix what has changed.
2. Dry run on 3 promos first. Confirm each reply parses to one JSON object with exactly the keys in `RUBRIC2.md`.
3. Then run all 158:
   ```
   python3 run_reader_openrouter.py <model-id> --rubric 2 --out answers_<model>_r2_run1.jsonl
   ```
   The script resumes if interrupted.
4. Run it a second time to a different file (`..._run2.jsonl`). You need two runs per model.

Blindness, non-negotiable:
- Each request contains only the rubric text and one promo's text.
- No web search for the reader. No results files. No product codes beyond what is in the copy itself.
- Temperature 0. One promo per request.

For **Jev**: write its own `call_model()`. Its input limit is 60,000 characters, so rubric 2 and the lead reading only, never the full promos. If Jev returns probabilities per option, save the expected value as the answer and keep the raw probabilities in extra keys.

Optional, later: **rubric 1** (full promos, about 1.5 million words in total). Only for models with a large context window. Estimate the cost first.

## Step 3: compare

```
python3 compare_reader.py answers_<model>_r2_run1.jsonl --rubric 2
```

It prints:
- agreement with Claude, question by question
- the five-cut backtest for Claude alone, the other model alone, and both averaged

Also measure repeat-run agreement for each model: compare run 1 with run 2 of the same model (edit the `base` path in the script to point at run 1, pass run 2 as the answers). Do the same for Claude by re-running the Claude reading once with your own Claude readers or the Anthropic API.

## Step 4: decide

Report one table to the user, one row per model:

| Model | Repeat-run agreement | Agreement with Claude | Alone (mean of 5 cuts) | Averaged with Claude | Cost per 158 promos |

How to read it:
- A gap under about 0.05 between models is noise on 158 promos. Do not declare a winner on that.
- Prefer the model with the highest repeat-run agreement.
- If "averaged with Claude" beats "Claude alone" by more than 0.05 on the later cuts (2025-07 onward), recommend adding that model as a second reader.
- Hindsight check: a model whose knowledge runs past a promo's mail date knows what happened next. Compare its score on promos mailed before its knowledge cutoff with those mailed after. If it only does well on the earlier ones, discount it.

## Step 5: only if a second reader earns its place

Re-fit the full model in `MODEL_SPEC.md` section 7 with that reader's answers added as a fifth copy sub-model, and re-run `round2b.py` (fix its hard-coded `/home/claude/...` paths first). The number to beat is `+0.62`.

## What not to do

- Do not use the OxfordHub analyzer's stored scores as labels; that analyzer saw results when it scored.
- Do not tune weights by hand.
- Do not test the head-to-head judge with a cheap model first; it carried the best within-product signal, so test it with the strongest models only, using `RUBRIC_H2H.md` and `inputs/h2h_packs.json`.
- Do not give the timeliness questions to a model without web search for promos mailed after its knowledge cutoff.

---

# Part 2: tracking the correlation over time

The +0.62 is a backtest. The only real proof is scoring promos before they mail and checking later. Build this as a small, boring pipeline.

## The record to keep

One row per promo, written at scoring time and never edited afterwards. Suggested table `promo_predictions`:

| Field | Notes |
|---|---|
| `creative_code`, `promo_code`, `product`, `bucket` | Bucket = front-end or back-end |
| `scored_at`, `mail_month` | `scored_at` must be before the first sale. If it is not, mark the row `late` and leave it out of the tracking numbers |
| `copy_hash`, `copy_version` | So you know exactly which text was scored |
| `model_version`, `rubric_versions`, `reader_models` | Any change to weights, questions or reader model is a new `model_version` |
| `score_final`, `score_copy`, `score_product_avg`, `score_h2h` | Keep the parts, not just the total |
| `band` | Low, middle or high, from fixed cut-offs set on the training data |
| `answers_json` | Every reader answer, raw |
| `pull`, `pull_rank`, `measured_at` | Filled in later. Empty until then |

Rule: predictions are frozen. If a promo is re-scored, add a new row; keep the first.

## When the result counts

- A promo's result is ready when it has 30 days of sales on at least 3 lists. Recompute pull scores with `pull.py` on the latest daily files, then fill in `pull_rank`.
- Leave out re-runs (first sale more than 60 days after the mail month) and report them separately.

## What to report, monthly

1. **Rolling correlation.** Spearman between `score_final` and `pull_rank` over the most recent 50 measured promos, with a bootstrap 95% range. Also front-end and back-end separately. Do not report a correlation on fewer than 30 promos; say "not enough yet".
2. **Each part on its own.** The same for `score_copy`, `score_product_avg` and `score_h2h`. This shows which part is carrying the result and which has stopped working.
3. **Band check.** Average `pull_rank` of promos scored high, middle and low. High should sit clearly above low. This is the number a non-technical reader should look at.
4. **Within-product check.** For products with 3 or more measured promos, correlation after removing each product's average. This is the test of whether the model helps choose between ideas for the same product.
5. **Biggest misses.** The five promos furthest above and below their prediction, with the copy and answers attached. Review these by hand each month; they are where new questions come from.
6. **Coverage.** How many promos mailed, how many were scored before mailing, how many have results.

## Alarms

Raise a flag to the publisher when any of these happens:
- Rolling correlation for `score_final` falls below +0.35 on 50 or more promos, or its 95% range includes zero.
- `score_copy` adds nothing over `score_product_avg` for two months running.
- The high band's average `pull_rank` is not above the low band's.
- Reader answers drift: the average of any question moves by more than half a point between months, or a reader model was changed by the provider. Re-run a fixed set of 20 past promos every month and compare with the stored answers; this catches silent model changes.
- More than 20% of promos were scored late.

## Retraining

- Refit weights no more than once a quarter, and only on promos measured at least 30 days. Every refit is a new `model_version`.
- Before switching versions, run the old and the new side by side on the promos measured since the last refit. Switch only if the new one is better by more than 0.05.
- Add a learned question only if it holds on promos mailed after it was proposed. Retire a question whose correlation has been near zero for two quarters.
- Never train on a promo's result before its prediction row was frozen.

## The first milestones

- **BIL LAUNCH - 1**: scored 7 of 10 blind (about 72nd percentile for back-end). Compute its pull score when 30 days of sales are in. First single out-of-sample check.
- **30 promos scored before mailing and measured**: first honest correlation. Expect a wide range; this only tells you whether the sign is right.
- **80 to 100 per bucket**: enough to learn weights properly and to compare reader models with confidence.

## A simple dashboard

One page, four things: the rolling correlation line with its range shaded; the three band averages as bars; a table of the latest promos with score, band and result; the month's biggest misses. Show the count of promos behind every number.

---

# Part 3: testing variants and combinations inside the tool

The publisher wants to try different variants and combinations from within the tool, without a developer editing scripts each time. Build two things. If "variants" turns out to mean only one of them, build that one first and ask.

## 3A. A model lab: try different model combinations

A screen (or command) where a user picks the ingredients, presses run, and gets the five-cut backtest back.

**What the user can choose**

| Choice | Options |
|---|---|
| Parts to include | Full reading (4a), second reading (4b), lead reading (4c), counted book traits (4d), product average, head-to-head |
| Reader model for each reading | Any model with stored answers: Claude, plus whatever Part 1 added (Gemini, Jev, etc.), or an average of several |
| How parts are combined | Equal rank-average (the default), one formula over all answers, or learned weights (only offered once there are 80+ promos per bucket) |
| Front-end and back-end | Shared weights, separate weights, or one bucket only |
| Question sets | All, or a named subset (for example lead-only, timeliness-only, without learned questions) |
| Training data | All promos, fresh promos only (re-runs excluded), one publisher, a date range |

**How to build it**

- One function, `run_experiment(config) -> result`, where `config` is a small JSON or YAML object with the choices above. The screen and the command line both call it. The current model is just the default config; save it as `configs/v1.json` and check it reproduces `+0.62`.
- Readings are expensive, experiments are cheap. Store every reader's answers once, keyed by promo, rubric version and reader model. An experiment only re-fits formulas on stored answers; it never calls an LLM. If a config needs answers that do not exist, say so and show the cost to produce them; do not run them silently.
- Every run is logged to an `experiments` table: config, date, user, the five cut scores, mean, front-end and back-end means, within-product score, and the count of promos. Nothing is overwritten.
- Show results as one row per run in a sortable table, with the current production model pinned at the top for comparison.

**Guard rails, so the lab does not fool anyone**

Trying many combinations on the same 158 promos will always turn up one that looks best by luck. Forty were tried to reach `+0.62`. Build these in:

- **A locked holdout.** Set aside the most recent 20% of measured promos. The lab's backtest never touches them. A config can be checked against the holdout only by an explicit "confirm" action, which is logged and limited (suggest: 3 per month).
- **Show the count.** On every results page: "N combinations have been tried on this data." The more tried, the less the top score means.
- **A noise band.** Next to each score, show its bootstrap range. Grey out any difference from the production model smaller than 0.05.
- **Promote by rule, not by eye.** A config replaces production only if it beats it by more than 0.05 on the later cuts, holds on the holdout, and then matches or beats it on live promos scored before mailing (Part 2) for at least 30 promos.
- **Pre-register.** Ask the user for one line on why they expect this combination to be better before the run. Store it with the result.

## 3B. A copy lab: compare variants of the same promo

For a writer or copy chief choosing between leads, headlines or whole drafts.

- Input: two or more variants for the same product (paste or upload), each labelled.
- Run the lead reading and second reading on each, then one head-to-head judge call that ranks the variants against each other and against that product's past promos.
- Output: the variants in ranked order; for each, its band and the three answers that most separate it from the others (for example hook, feels new, one idea). Show answers side by side so the writer sees why.
- Run the judge twice with the variant order shuffled. If the two runs disagree on the top pick, say "too close to call" rather than naming a winner.
- Save every comparison. When the variants are later split-tested, record which one won. That builds the lead-level data set the model most needs (see `MODEL_SPEC.md` section 10), and after about 50 such tests it gives a direct accuracy figure: how often the tool's top pick won.
- Be honest in the interface: within the same product the ranking correlates about +0.3 with results. It is a guide for which variants to test first, not a replacement for the split test.

## Order of work

1. `run_experiment(config)` with the default config reproducing `+0.62`.
2. The answer store and the experiments log.
3. The copy lab (3B): it is useful to writers on day one and starts collecting lead-level results.
4. The model lab screen (3A) with its guard rails.
5. The holdout and promotion rule, before anyone is allowed to change the production model.
