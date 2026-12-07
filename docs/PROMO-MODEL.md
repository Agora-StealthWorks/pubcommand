# Promo model: prediction, tracking and rules

The promo model predicts how a long-form promo (a sales letter or video script) will sell, from its copy, before it mails. This page says what the model is, the result it predicts, how it is tracked, what the Brain learns from it, and the firewall that keeps results away from the AI readers.

## What the model is

- AI **readers** answer fixed questions about the copy (a full reading, a second reading of the opening and close, an opening reading, and a head-to-head ranking against the same product's earlier promos). They never see results, codes or sales. See `apps/web/src/features/promo-model/readers/README.md`.
- **Code** turns the answers into a score and combines it with the product's past average and the head-to-head ranking. The AI never outputs the final score.
- Every prediction is **frozen** when it is made (`promo_predictions`). A re-score (only from Score now) adds a new row; the first one is the prediction of record. A prediction made after the code's first sale is marked **late** and never judged.
- Every prediction records its **context** (`parts.context`): **pre_mail** when it was made before the promo mailed (a planned mail month this month or later, no sales on its code, no past run start, not an iSpy, Intel or imported promo), otherwise **backtest** (older rows without a context count as backtests). Only pre-mail predictions get web search for timeliness and count in tracking; backtests are shown on the promo with a "backtest, not pre-mail" label and counted apart. A review starts scoring by itself only for a new upload with a planned mail month (its first review); everything else is scored with Score now, so a bulk re-analysis never re-scores old promos.
- Tested on promos it never saw: **+0.62** (Spearman correlation with the result rank, 158 promos). About 40 variants were tried on the same promos, so copy alone is treated as +0.50 to +0.55. Scoring the same promos twice on two halves of their lists agrees at about 0.85: that is the ceiling for any predictor.

## Versions

New promos are scored with the **production version** (`PRODUCTION_MODEL_VERSION` in `features/promo-model/artifacts.ts`, today **v1.2**). Every prediction stores the version that made it (`promo_predictions.model_version`) and is never re-scored by another version: predictions made with v1 keep `v1` and stay frozen. A Score now on an old promo adds a new row with the production version beside the old one; the first row stays the prediction of record.

| Version | What it is | Five-period test: final (front-end, back-end) | Copy | Product average | Status |
| --- | --- | --- | --- | --- | --- |
| **v1** | The first model: three blind readings, 74 counted traits, product average and head-to-head, fitted on the 158 testbed promos. | +0.618 (+0.558, +0.435) | +0.539 | +0.479 | Retired: its predictions stay frozen as v1. |
| v1.1 | v1 refitted on the production API reader's own answers instead of the stored testbed readings (`tools/promo-model/reader-compare/RESULTS.md` Part 3). | +0.610 | | | Tested, never shipped. The name stays with that test. |
| **v1.2** | v1 refitted the same way **without 16 formatting traits** (below). | +0.614 (+0.549, +0.446) | +0.543 | +0.479 | Production for new scoring since December 2026. |

**Why v1.2 drops 16 traits.** Our promos are mostly videos, read as transcripts. Sixteen of the counted traits measure how the transcript was typed, not what the promo says, so they follow the transcriber's habits: `B_allcaps`, `B_bullets`, `B_ellipses`, `B_subheads`, `B_parens`, `B_exclaims`, `B_commas_per_sent`, `H_one_line_paras`, `H_para_len`, `M_bullet_fascinations`, the three sentence-length traits `H_sent_len`, `H_long_sent_share`, `H_short_sent_share`, and `B_transitions`, `B_questions`, `E_questions_answered`. v1.2 is v1 refitted with the same procedure (same readings, fits, settings and weights) without them; nothing was tuned by hand. Approved by Stephen on 1 December 2026.

**Its numbers.** The five-period test (`tools/promo-model/reproduce.py`): fit on the promos launched before each of five cut dates and measure the Spearman correlation with the result rank on the rest, then average. With the forests' seed as shipped (0), v1.2 scores +0.614 against v1's +0.618; over five forest seeds the means are +0.616 and +0.615 (v1.2 minus v1 per seed: −0.004 to +0.005). So the difference is noise: **no loss**. The counted-traits part alone improves (+0.48 against +0.45 at seed 0; +0.49 against +0.43 over seeds), copy goes from +0.539 to +0.543, front-end final from +0.558 to +0.549 and back-end final from +0.435 to +0.446. The full numbers are in the artifact's `validation` block.

**How a version is shipped.**
- `tools/promo-model/common.py` `MODEL_VERSIONS` says how each version is built (its readings and dropped traits); `reproduce.py` and `export_v1.py` both read it. `export_v1.py --version v1.2` writes `modules/promo-studio/model/artifacts/v1.2.json` with the weights, distributions and bands, `droppedTraits`, and `validation` (the five-period test of the exported model, v1 beside it, and five forest seeds).
- The scorer (`modules/promo-studio/model/score.ts`) reads each part's features by name from the artifact, so a version without some traits needs no special case; all 74 traits are still counted.
- On every boot, `ensureModelVersions()` (`features/promo-model/versions.ts`) registers v1 and v1.2 in `promo_model_versions` when missing (v1.2 with its five-period numbers in `metrics`), makes the production version the `production` row (the one before it becomes `retired`), and records each adopted change once in `promo_model_experiments` with its hypothesis, numbers and "adopted". Each change is in the platform audit log (`promo_model.version_registered`, `promo_model.version_promoted`, `promo_model.experiment_recorded`). A second boot changes nothing.
- Scoring never adds a second prediction for the same promo and copy from any version, except by Score now; the database refuses any change to a prediction except filling in its result once.
- The promo record's copy factors hide the same 16 traits, and the Copy part says how many counted traits its version read (74 for v1, 58 for v1.2).

## The result it predicts

**Same-list pull**: how a promo sold compared with other promos sent to the same lists, over each list's first 30 days. Front-end promos are judged on orders, back-end promos on sales. The result is shown as a rank from 0 to 1 within front-end or back-end (`pull_rank`). It is worked out every night from Reporting's sales by the job `promo-model.pull` (`docs/REPORTING.md`, Same-list pull). When a code's result is complete (30 days on at least 3 lists) it is frozen, and predictions made before the first sale get its rank. Re-runs (first sale more than 60 days after the mail month) are reported apart and never judged.

## Letter grades

The prediction and the actual result are also shown as a letter grade (A+ … D), only to make them easier to read;
the model and the pull are unchanged (`apps/web/src/features/promo-model/grades.ts`). The band picks the letter: high → A,
middle → B, low → C or D, so a grade always agrees with its band. The percentile within the bucket picks the step:
high A+ (95th+), A (85th+), A-; middle B+ (56th+), B (45th+), B-; low C+ (22nd+), C (11th+), D. An actual result is graded
the same way from its same-list pull rank, banded by thirds. Agents get `grade` next to `band` and in `result`.

Wherever a grade shows (the Predicted pull card, the actual result, the Promo Directory) the page carries the legend
"A = top third, B = middle third, C/D = bottom third. Percentiles are within front-end or within back-end promos."
(`ui/format.ts` `GRADE_LEGEND`). The actual result reads like the prediction, "B · 55th percentile" (grade, then the
pull rank as a percentile; the raw rank is in the tooltip). A **re-run** (first sale more than 60 days after the mail
month: `promo_pulls.is_rerun`, else computed from the pull's first sale and the mail month with the mail-months
fallback, `pull.ts#isRerun`) is marked on the result line: re-runs pull worse for reasons the copy can't fix. Agents get
`result.rerun`.

## The promo record page

**Real-world results come from Reporting** (`reporting-results.ts`, docs/REPORTING.md "Promo results from
Reporting"). For a promo whose creative codes have rows in Reporting's `sales_records`, the Results tab shows the
same-list pull grade and percentile, first-30-day orders and revenue (owner organization only), lists, the Mail date
and any re-mailings, and the first and last sale. Money counts only sales of the organization's own registry
publications (by pub code), so another organization's code typed onto a promo shows no money. The Performance import (an organization's Google Sheet or upload)
is only the fallback for promos with no Reporting rows. The tier, the real-world score, the similar-promo training
pairs, calibration and best performers (`promos/insights.ts`) follow the same rule.

**Mail date.** The header shows **Mail date** (Reporting's earliest `mail_date` across the promo's creative codes)
and "Mailed again: Sep 2025" for later distinct mail dates; without Reporting data it shows **Planned mail date**
(the planned mail month) or **Approx. mail date (no Reporting data)** (the old run start date or the testbed month),
in italics. The old "Approx. date it started running" field is now "Approx. mail date (no Reporting data)" on the
Details tab and is no longer asked on upload.

**Creative code.** Upload asks for it (optional) next to the publication, suggesting Reporting's creative codes for
the publication's pub code (`suggestCreativeCodes`, codes only, the organization's own publications). A promo without
one shows **Add creative code** in its header (to Versions → Scoring details) and an **Add creative code** box on the
Results tab (audited `promo.model_fields.updated`).

The page header shows one grade: the Promo Model prediction. The old Performance-sheet tier ("Middle 35%", a
percentile band of imported revenue or orders within the promo type, `modules/promo-studio/performance.ts`) used to sit
as a chip next to the title and contradicted the prediction; it now shows only under Results → Real-world results.

**Copy factors** (`factor-labels.ts`, `factor-help.ts`, `ui/copy-factors.tsx`):
- By default only the factors that **held** (rules.ts status held; the back-end rules count on back-end promos, as
  `back_end_rule`). The 17 held rules read 15 answers on a front-end promo (hook, feels new and one idea are asked in the
  full and the opening reading) and 20 on a back-end promo. Everything else (about 160 answers and counted traits) is
  under a collapsed **Show all inputs (N)**. Offer, guarantee, call to action, testimonials and track record are all
  there: none held within product. The one guarantee rule that held (a win-count guarantee hurts back-end promos) stays
  in the held list on back-end promos.
- "Held" is worded as a pattern, never a promise: more of it goes with better (or worse) pull within the same product,
  on promos the model had not seen. Only a split test shows that changing a script raises pull.
- Every factor has an **ⓘ** (a button that opens on hover, focus or tap): what the reader is asked (the rubric
  question, from `readers/rubric-text.ts` and the opening rubric) or what a trait counts, then the evidence: "Held:
  +0.33 within the same product", "Did not hold", or "Counts toward the score; not tested on its own." It never shows
  a weight or an importance number: the inputs overlap, so one input's weight is not its importance. The text is
  display only; no reader file imports it (the firewall test and `factor-help.test.ts` check).
- Counted traits have plain labels and a generic theme (Readability, Emotion, Persuasion, Proof and credibility,
  Opening, Reader questions, Offer and close). No book or author names anywhere on the page, in agent JSON or Brain notes.
- **Gaps vs top third** compare with the product's own top-third training promos only (`productTopThird`): hidden when
  the product has no top-third row, fewer than `minProductPromos` (3) training promos, or the prediction is copy only
  (the same "fewer than 3 earlier promos" rule). Never the bucket-wide levels under the product's name.

### Copy-only predictions: the likely range

A copy-only prediction (fewer than 3 earlier measured promos of the product) is the model's weakest case, so the card
shows "Low confidence: scored on the copy alone" and a **likely range** instead of a bare percentile, with the point
estimate beside it (`copy-range.ts`). The range is computed from out-of-fold evidence:
`tools/promo-model/export_copy_range.py --version <v>` refits the version's four copy parts (v1.2's without the
formatting traits) with the same 10-fold split its reference distributions use (it checks the copy distribution equals
the version's artifact) and stores, per bucket, each training promo's out-of-fold copy-only percentile and its actual
pull rank (`features/promo-model/copy-range-v1.json`, `copy-range-v1.2.json`; results-derived, no keys). For a new
prediction we take the 20 training promos whose out-of-fold copy prediction was closest and show the middle two-thirds
of where they landed (their 1/6 and 5/6 pull-rank quantiles): "two in three landed between …". The range can be wide
and need not be centred on the point estimate (back-end training promos pulled high overall). Each prediction uses the
pairs of its own model version (a v1 prediction v1's, a v1.2 prediction v1.2's); a version with no pairs file shows no
range, so a new version needs its file generated before it ships. Agents get `confidence: "low"` and
`likely_range`.

### How this was analyzed (provenance)

The Predicted pull card ends with a small box: the **Promo Analyzer model** (`Promo Model <modelVersion>`, read from
the prediction, never assumed) and the **LLMs** per part, from `promo_predictions.reader_models` (r1, r2, opening,
h2h) and the version's transcription reading (`promo_readings` part `transcript`), with friendly names from one helper
(`provenance.ts#modelDisplayName`, e.g. "Claude Opus 5.5 (readers, head-to-head judge)"). The Review tab shows the
written review's LLM (`promo_analyses.model`). Agents get `model_version`, `model_name` and `llms`.

## Tracking (console → Promos → Promo Model)

Organizations see a read-only summary of their own predictions under **Promos → Promo Model** (`/promo-studio/model`, `promo.read`; `features/promo-model/org-model.ts`): the model card in plain words, the rules that held, counts of pre-mail predictions and backtests, promos with 30-day results, and band averages once 30 pre-mail predictions are judged. Never revenue or orders.

The **Promo Model** page in the admin console (`/promo-model`, sidebar **Promos → Promo Model**) is for platform staff who can see Reporting (`platform.reporting.view`). Its **Tracking** tab shows, live:

- **Rolling correlation** over the latest 50 measured promos, with a bootstrap 95% range (2,000 resamples, seeded), overall and for front-end and back-end. Below 30 measured promos it says **Not enough yet (n of 30)**.
- **By model version**: each version's own rolling correlation (overall, front-end, back-end) next to its five-period baseline from `promo_model_versions.metrics`, and how many of its predictions are measured. A prediction counts for the version that made it (the prediction of record), so v1 and v1.2 results are never mixed. The monthly tracking note has the same table.
- **Promo Backtest Data**: promos scored after they ran (backtests and late scorings: the testbed, copy imports, VidRipper captures, iSpy and Intel promos, the score-unscored backlog), each compared with its code's frozen 30-day result rank (`promo_pulls`, kind `frozen30`, source `reporting`), read at display time in its own transaction (`loadPastResults` in `run-brain.ts`, pure part `past-results.ts`; only this page loads it). Per model version, two rows: **not used to build the model** (the fair number) and **used to build the model** (it flatters the model: the weights were fitted on those promos). A promo counts as used to build the model when its code or a sibling code with the same stem (TPUUNICORN1 / TPUUNICORN2) is in the training corpus, or when its copy is a testbed reading's copy (`promo_readings.reader_model = 'claude-testbed'`, same copy hash). Columns: promos, overall, front-end, back-end, and **copy score alone** (the final score's product average can include results of promos mailed later). One scoring per code per version (the latest, whatever its bucket); re-runs are left out. A number shows from 10 promos, with the bootstrap range; a cell from fewer than 30 is marked **small sample**. Below the table: band averages and where the promos came from (`promos.source`). Readers stay blind (they never see results); these promos never count toward the live tracking, coverage or alarms, and the prediction's own `pull_rank` stays reserved for pre-mail predictions. Console only.
- **Average result rank by predicted band** (Low, Middle, High), with counts. High should sit clearly above Low.
- **Within product**: the correlation after removing each product's average (products with at least 3 measured promos).
- **Each part on its own**: copy score, product average, head-to-head, and copy plus product average.
- **Coverage** for the month: promos first mailed (from Reporting's mail dates), scored before mailing, scored late, with 30-day results, re-runs, and backtests (counted apart). Coverage, the late share, every correlation, the bands and the rules' live evidence use pre-mail predictions only.
- **Biggest misses**: the five promos furthest above and below their prediction (measured this month, or the latest 50 when none were).
- **Alarms**: rolling correlation below +0.35 on 50 or more promos, or its range includes zero; copy adds nothing over product average two months running; High band not above Low; more than 20% of the month's promos scored late; reader drift (the 20-promo monthly re-read, shown as "not checked" until it is built).

Every number shows the count behind it. Ranks and correlations only: never revenue.

## How the model works (top of the Tracking tab)

The Tracking tab opens with **How the model works** (`features/promo-model/overview/`), built at runtime from `promo_model_versions` and the model artifacts. It starts open on a person's first visit and closed on later ones (remembered in the browser; it stays open if the browser blocks storage). Visible labels are plain words ("match with real results", "copy model", "pulled toward the overall average"); the technical names (Spearman ρ, ridge regression, random forest, shrinkage with k = 3) are in the ⓘ popovers. Counts come from the production artifact and always name the version, the same number in the diagram and the table (e.g. "63 answers" for the full reading, "58 counted traits (v1.2)").

- **A diagram** of the flow: promo copy (PDF, Word, screenshots) → vision transcription when there is no text → clean text (codes, file name and title stripped) → the **blind zone** (full reading, second reading of learned questions and timing, opening reading of the first ~170 words, head-to-head judge; readers get only the cleaned copy, launch month and offer type) → the counted traits (code, no AI; the number comes from the production artifact) → the copy score (ridge for the two readings, random forest for the opening reading and the traits, added as ranks) → product average and head-to-head → **final = copy + 2 × product average + 2 × head-to-head** (weights from the artifact) → percentile within front-end or back-end → band (thirds) → letter grade → after mailing, the same-list pull (first 30 days) compared with the frozen prediction, feeding tracking and the Brain, one way only.
- **Latest results**: each model version's five-period test (Spearman, final score and each part, with front-end and back-end), read from the artifact's `validation` block or the version's `metrics` (any of the usual shapes). Parts v1 does not store come from the documents (`overview/validation.ts` `V1_DOC_VALIDATION`: RESULTS.md Part 2 and reproduce.py), and the page says where each number comes from. Below it: the live number so far (pre-mail predictions against the 30-day result, with n, and "not enough yet" under 30) and a one-line meaning of Spearman +0.62 (the better seller of two promos is picked about 7 times in 10).
- **What it is made of**: each part's weight and number of inputs, from the production artifact.

## Reader playground (Promo Model → Playground)

The **Playground** tab (`/promo-model/playground`, same permission as the page: `platform.reporting.view`) lets staff try other AI models as the readers and see whether the model would predict sales better with their answers. Promo analysis only. Code: `apps/web/src/features/promo-model/playground/`.

- **Pool.** Every promo with copy and a measured same-list pull, one per creative code (`sample.ts`): the 158 testbed training promos (full copy from `tools/promo-model/testbed/inputs/promo_copy_full`, shipped in the image; baseline answers from `artifacts/training-readings.json`; the testbed's head-to-head groups) plus live, unmerged production promos whose current or primary version has text and whose creative code has a frozen 30-day pull (not re-runs, not training codes). A production promo is usable once it has the production reader's stored readings (r1, r2, opening); the page shows the pool size ("N promos have copy and a result") and how many can be used now. Production promos have no stored head-to-head group, so that part is 0 for them on both sides.
- **Picks.** A reader per part (full reading, second reading, opening reading, head-to-head judge): an OpenRouter model id from a list of current Claude (Opus 5.5, Sonnet 5.5, Fable 5.2, Haiku 5.5), Gemini (4 Carbon, 4 Neon, 4 Hydrogen), GPT (6.2 Astra, 6.2 Sol, 5.5) and DeepSeek (V4 Pro, V4.1 Flash) models plus any new ones the watch found, or **Keep the production readers' stored answers** (no cost). Default: the production reader (`anthropic/claude-opus-5.5`, the model production calls as `claude-opus-5-5`). When a run starts every id is checked against OpenRouter's live model list (exists, takes a strict JSON schema, has room for the part's largest request).
- **Two stages.** **Screening** (a checkbox, on by default): about 20 promos, one run; reports agreement with the production readers' answers (mean per-question rank correlation and exact-match rate; the judge: rank agreement with the stored ranking) and a rough **Matches real results** (below). **Full test**: the whole pool by default, two runs per promo, at least 60 promos (fewer shows a warning), the five-period time split. Only the full test counts.
- **The five-period test** (`fit.ts`, a TypeScript port of `tools/promo-model/common.py` and `reproduce.py`): for each date (2025-01, 2025-07, 2025-10, 2026-01, 2026-04) every part is refitted on the promos launched before it (StandardScaler + RidgeCV with the exact leave-one-out choice of alpha; random forests of 500 trees, at least 4 promos per leaf, a third of the features per split; product average with k = 3; ph by least squares on the leave-one-out product mean and the head-to-head score), the later promos are scored (copy = sum of the four part ranks, final = copy + 2 × rank(product average) + 2 × rank(ph); weights and inputs from the production artifact, so a version that drops traits drops them here too), and Spearman with the actual pull is averaged over the five dates, with front-end and back-end (subsets of at least 12). The same is done with the production readers' stored answers on the same promos (the baseline). On the testbed's stored readings the port gives final +0.610 against Python's +0.618 (copy +0.538 and product average +0.479 match; the forests differ only by random seed), checked in `fit.test.ts`. The page shows the test promos per period.
- **Noise and winners.** A difference under 0.05 from the baseline is shown grey as "within noise" (the reader-compare rule). A run is marked **beats current reader** only when its final score is more than 0.05 better and it wins on at least 4 of the 5 periods. The page shows how many reader combinations have been tried (plus about 71 variants before the playground) as a multiple-comparison warning, and each run's self-agreement (run 1 against run 2: median per-question rank correlation; the judge: rank agreement).
- **Leaderboard and screening tables, in plain words** (`playground/labels.ts`). The readings are called Full (Full reading, 50 questions), Second (timing & learned questions), Opening (first ~170 words) and Judge (head-to-head judge), with full names in tooltips and a legend; readers read like "Full, Second: DeepSeek V4 Pro · Opening, Judge: Claude Opus 5.5". Full tests: readers, promos, **Predicts real results (five-period test)** (the main number: the five-period Spearman ρ, front-end and back-end), **Change vs current** (grey "within noise" under 0.05), **Copy only** (predicts real results and change), **Predicts real results by reading**, **Consistency (2 runs)** (self-agreement), actual cost per promo, **Seconds per reading** (median), date and status; a run that wins is marked **beats current reader**. On a phone each run is a card. **Screening runs**: a collapsible **How to read this** box (open on the first visit) explains the yardstick, and that screening's real-results number is rough. The newest finished screening run whose four readers are all the production reader is marked **Current reader (yardstick)** (the noise floor: the current reader against its own stored answers). **Agrees with our current reader** and **Judge agrees with current** show each reading as a bar with **High** (within 0.05 of the yardstick's number for that reading, or above), **Medium** (up to 0.20 below) or **Low**, the number and the share of identical answers; with no yardstick yet, fixed lines (0.6 / 0.4) are used. Consistency shows "— (screening runs once)". **Matches real results** (`score.ts#realResultsMatch`, `run.ts#realResultsFor`): only the sample's promos with a measured same-list pull (`promo_pulls`, kind `current`, source `reporting` or `testbed`; the matching bucket first, Reporting before the testbed) are used. Each is scored with the run's model version's **fixed** weights (`scorePromo`, exactly as the live pipeline; no refit; average of the runs; head-to-head position from the run's own ranking, or the stored one) once from the run's answers and once from the production reader's stored answers (the yardstick); each side's Spearman with the actual pull rank is shown as "0.41 (n=18)" with the current reader's number under it, and a 90% seeded bootstrap range (2,000 resamples, `stats.ts#bootstrapSpearman`) in the ⓘ. Greyed out below 15 promos (`REAL_RESULTS_MIN_N`). The page says: "Rough: 20 promos is too few to trust, and these promos helped train the model, so numbers run high. Use it to spot a clearly worse reader, not to pick a winner. The Full test is the real measure." The job stores it in the screening results after the readings; finished runs scored before it existed get it on page load from their stored answers (`withRealResults`: one pull query, nothing saved, no reading). No results ever reach a reader: scoring happens after reading, server-side, and the readers' firewall test is unchanged. The ⓘ popovers (`ui/info-tip.tsx`) render in a portal with fixed positioning, so a table's scroll box cannot clip them.
- **Cost.** The page shows the estimate for both stages before a run. Each request is built with the real `buildBlindRequest`, so its size is exact; characters become tokens at 2.6 per token (measured on Opus 5.5's readings of these promos; other tokenizers count fewer) and each answer counts a generous fixed size (full reading 1,500, second 1,200, opening 300, judge 2,500 tokens), priced at the model's live OpenRouter price, times the runs. Rule of thumb on the page: one full pass of a top model over all 158 full scripts is about 2M input tokens (about $30–35 at $16 per million) and two full runs need about $70, so a full test of a top model needs a platform admin to raise the cap. A confirm click names the cost; the server recomputes it and refuses the run if it changed.
- **Spending limits.** A cap per run ($50; a platform admin, role super admin or admin, can raise it for one run, up to $500) and a **monthly budget** (platform setting `promo_model.playground`, default $50, set by platform admins on the page, audited as `promo_model.playground_budget_set`). Spend is counted by the month it was spent: every save of a run's progress adds what its readings cost to a monthly ledger (platform setting `promo_model.playground_spend`, `{ "YYYY-MM": dollars }`, in the same transaction). Month-to-date = this month's ledger + what queued and reading runs may still spend (estimate minus spent). Starting a run checks the budget and inserts the run in one transaction under an advisory lock, so two quick submits cannot both pass. While reading, each reading's estimated cost (its request size × the model's list price, saved on the run when it was confirmed) is reserved against the cap before it starts, counting readings in flight; when the next one would go over, the run stops with status **capped** (it is scored if enough promos were read). A reply that reports no cost is priced from its token counts at those saved prices.
- **The job.** A run is a `promo_model_experiments` row (config: kind `reader_playground`, stage, picks, sample keys, pool size, groups, runs, estimate, cap, model version; metrics: status queued, running, done, failed, stopped or capped, actual cost, latencies, the answers and the results, the lease, failed ticks; `n` = promos scored; `tried_count` = distinct reader combinations tried so far). The job `promo-model.playground` (every minute, idle when nothing is queued) claims one run with a 15-minute lease (`leaseUntil` and a random `leaseHolder`), reads through `runReading` with `via: "openrouter"` on the **background key** (the same `buildBlindRequest`, answer checks and head-to-head shuffling as production; at most 4 requests at once, one start every 3.5 seconds), and scores the run when all readings are in. It never pays twice for a reading: one OpenRouter attempt waits at most 3 minutes with at most 2 retries and never runs past the tick's 14-minute timeout; the tick stops starting readings about 4 minutes before its lease or timeout ends; it saves after every reading, and each save renews the lease, locks the row, checks the tick still holds the lease and merges what changed (cost, answers, counts) into what is stored. A tick that lost its lease stops without saving. A saved answer is never asked again. A tick that throws (reading, saving or scoring) still saves its progress and releases the lease; after 3 failed ticks the run is marked failed with a plain reason. Starting a run is audited as `promo_model.experiment_started` on `promo_model_experiment`. Prompts are never stored or logged; only answers are kept, and readers never see results (the firewall test still covers `readers/`).
- **OpenRouter keys.** Three Railway variables (DEPLOY.md): `OPENROUTER_API_KEY` (main: work a person starts and waits for), `OPENROUTER_API_BG_KEY` (background jobs: the Playground's readings and the model watch) and `OPENROUTER_API_DEV_KEY` (used, and preferred, wherever `NODE_ENV` is not production). `openRouterKeyName(purpose)` in `packages/ai/src/openrouter.ts` picks one: in production the purpose's key, else the main key; elsewhere the dev key, else the purpose's key, else the main key. The page shows which one is in use by name only ("Key in use: background key (OPENROUTER_API_BG_KEY)"); values are never shown or logged.
- **New-model watch.** The weekly job `promo-model.model-watch` (Mondays) reads OpenRouter's public model list (no key needed; when a key is sent it is the background key) and remembers what it has seen (platform setting `promo_model.model_watch`). Models new since the last check from Anthropic, Google, OpenAI and DeepSeek, or from any maker with a context of 200,000 tokens or more, that take a strict JSON schema, appear under **New models to try** with prices for 90 days, and are audited as `promo_model.new_models_found`. It never starts a paid test.
- **Holdout and switching.** The time split is the unseen test. Newly mailed promos are a second one: the page shows the production readers' live number (pre-mail predictions with 30-day results). When a run beats production the page shows a proposal note only; switching production readers is a separate, explicit, audited admin change to the scoring pipeline, never done from the Playground.
- **Why refit per period.** The testbed promos are the ones the shipped model was fitted on. Scoring them with the shipped weights would be in-sample and could favour a noisier reader that happens to fit them, so the playground uses the same time-split test as every other Promo Model number.

## Rules

The **Rules** tab lists what held up and what did not when the model was tested (`apps/web/src/features/promo-model/rules.ts`): held within the same product (hook, a lead that feels new, Four U's, lead type fits awareness, one belief, open loop, one idea), held on later promos (a brand-new service, access to power, a counted set of picks, one definite pick, a rising topic), back-end specific (teach-yourself framing, win-count guarantees, effort and percent-gain headlines hurt; plain share-buying helps), did not hold or reversed (lead type alone; proof, offer, guarantee and call-to-action within a product; money-pool headlines; a hidden asset class), timing answers not yet confirmed, and market direction (does not predict). Each rule has its reader answer keys, scope, r, n, status (held, not held, reversed, unproven, retired) and source. `ruleForAnswerKey()` tags a reader answer with its rule so the promo record's copy factors can show it.

Each rule is also checked on promos scored before mailing (live r with a range, once 30 are measured). A rule whose live correlation stays near zero (under 0.05) for two quarters of monthly checks becomes **retired**.

## What the Brain learns (Master Brain folder "Promo model")

The job `promo-model.brain` writes these notes on the 1st of each month (reporting on the month just ended), on boot when the model card is missing, from Usage → Jobs → Run now, and from **Update Brain notes** on the Promo model page (each logged as `promo_model.brain_notes_updated` on `main_brain_note`, counts only; job runs carry `scheduled: true`):

- **Model card**: what the model is and predicts, the tested numbers with their caveats, the production version from `promo_model_versions`, the limits, and that the old OxfordHub and vault lesson stores are unverified, outcome-derived.
- **One note per rule** with its status, testbed evidence and live evidence by month.
- **Corrections of record**: OxfordHub's stored scores saw results, so they are not labels; the header-leak correction (+0.46 to +0.24); mail month, not first sale; market direction alone does not predict.
- **Promo model tracking: <month>**: the month's report, one note per month.

Notes are keyed (`promo-model:model-card`, `promo-model:rule:<id>`, `promo-model:corrections`, `promo-model:tracking:<YYYY-MM>`), so a rerun updates them in place. A note a staff member edited is never overwritten, and an archived note is not brought back. Notes never contain revenue figures (`assertNoMoney`). BrainChat can explain the model and its rules to staff from them.

## Platform-wide record and the market library

A promo is one record for the whole platform, with an **owner organization**. Each promo has an `ownership`:
`internal` (the owner's own promo), `external` (a market promo: Paradigm, Banyan, Stansberry and other houses, captured
by PubCommand staff in the console workspace, `pubcommand-console`) or `affiliate`. A duplicate folded into another
promo keeps its row with `merged_into_id` set to the surviving promo.

- **Who can read what.** An organization reads its own promos (not those set to Platform admins only). **Market promos** (`external`, not deleted, not merged, visibility All organizations, their default)
  are readable by every organization with Promo Analyzer access (`promo.read`) as a shared swipe library. Only the owner
  organization and the admin console (below, "The console has every control") can edit a promo, add drafts or score it.
- **Where people see them.** The Promo Directory's filter bar has **Promos** (the organization's own promos, every
  brand, and other organizations' promos shown to all organizations, in one list; below) and **Market**
  (`?scope=market`, with the same search and filters). On an organization site a market row opens
  `/promo-studio/market/<id>`: the promo record, read-only, under the line "Market promo · captured by PubCommand staff ·
  read-only". It shows the headline, the prediction, the breakdown, copy factors and versions; no review, results, files
  or actions. In the console the row opens the full promo record instead (and the old market link redirects there).
- **What a market read returns.** The Market list is the collection read (`?scope=market`). One market promo opens
  through `features/promo-model/market.ts#loadMarketPromoView(id, version, { viewerOrgId })`: the owner's record view
  with scoring turned off, only for an external promo, read through `platformTx`. Its publisher and gurus are the
  registry records' names (`promos.publisher_ref_id`, `promo_gurus` with role guru) as the viewer's organization sees
  the registry; the old text columns show only when the promo has no link of that kind.
- **Merged promos are never listed.** Every promo list and count (the Promo Analyzer list, Directory, Lessons,
  Performance, best performers and real-world scores, the wiki's promos box, BrainChat's promo tools, the head-to-head
  groups, package examples) filters `merged_into_id IS NULL`. Opening a merged promo's own id still works.

## An organization's Promo Directory: one list

An organization's Promo Directory (`/promo-studio`) shows, by default, **its own promos (every brand it may see) and
every promo other organizations share with all organizations** in one list (`directory.ts#listDirectory`, scope
`ours`: two collection reads, the second with `sharedFor`). There is no separate "Shared by other organizations" tab:

- Under each title is one short line, **Brand: <brand name>** (no publisher, no organization; Stephen, 2 Dec 2026),
  then the gurus (the table has no Guru column). When the console's Organization · Brand column is shown, the table
  leaves the brand line out (the column has it); phone cards always show it. Rows from other organizations carry a
  small **eye icon** right after the title, where the lock goes (tooltip "Another organization's promo: you can view
  it, not change it"), and open `/promo-studio/shared/<id>`. Own rows open the promo record as before. An
  organization's list has no Organization · Brand column and no Organization or Brand filter (the console keeps both);
  **Ours only** stays.
- **Publication type** column: the linked publication's type from Console → Admin Settings → Publication types (e.g.
  Back-end, Pro), else the Promo Model bucket, else "—" (`directory-core.ts#promoTypeLabel`). It is never the
  analyzer's offer format ("Mega-Bundle VSL"): the promo record shows that as a small **Format** detail.
- **Mail date**: only the first mail date (Reporting's earliest, else the planned or approximate month). Re-mailings
  are not listed in the directory; the promo record still says when it was mailed again.
- **Tier**: a promo with no Reporting result yet shows a muted **Pending** (tooltip "Tier comes from the first 30 days
  of sales in Reporting"); a Pro or other ungraded type shows **Not graded**.
- A **lock** marks an own promo no other organization can see (`DirectoryRow.orgOnly`, organization view only): its
  visibility in effect is not "All organizations", or (for a promo of ours, not market) the platform sharing switch or
  the organization's own sharing is off. The list computes the default visibility for its own promos for this
  (`readCollection` `withDefault`). The console never shows the lock (it sees every promo).
- **Organization** filter (console only now): Organization: all, **Ours**, each organization with shared promos here, and **Other
  organizations** (`?org=ours`, `?org=<id>`, `?org=others`). The **Ours only** button toggles `org=ours`. The Brand
  filter follows the chosen organization. An old `?scope=shared` link opens the list with `org=others`.
- The platform sharing switch off, or an owner's opt-out, leaves those promos out; "Organization only" and "Platform
  admins only" promos of other organizations are never listed.
- A member limited to one brand sees only that brand of its own organization, plus other organizations' shared
  promos.

## The complete collection (console Promo Directory)

The console's Promo Directory (`/promo-studio` in the console workspace) lists **every live, unmerged promo of every
organization and brand, plus the market library**, with Organization and Brand filters and the usual ones (publisher,
publication, guru, type, results tier, predicted grade, mail-date range, **Copy: has copy / missing copy**). An
organization's **Our promos** covers all its brands (a member limited to one brand sees only that brand), with a Brand
filter. Data: `features/promo-model/collection.ts` (one platform SQL read per view with explicit filters; pulls,
mail dates and registry names in memory; no per-row queries), `directory.ts#listDirectory`. Every row, whatever its
organization or visibility (market promos included), links straight to the full promo record `/promo-studio/<id>`
(`ui/directory-view.tsx#rowHref` with `inConsole`).

## The console has every control (any organization's promo)

Nothing is held back from the admin console. Opening **any** promo in the console (any organization, any visibility,
"Platform admins only" and market promos included) shows the **full promo record page** with every control the owning
organization has, plus the console-only ones:

- **Score now** / **Analyze** / **Re-analyze**, **+ Add new draft** (save, score, or open in Copy lab), versions.
- **Scoring details**: front-end/back-end, creative code (also **Add creative code** on Results), planned mail month.
- **Breakdown** edits; **publisher, publication and gurus** (the registry pickers show what the owner organization may see).
- **More**: Details (title, promo type, status, code, price…), Documents (upload, remove, download), Package (the copy
  packager: start, generate, edit, approve, export), Training, History (**Delete promo**), the Word/Markdown export, the
  older analyzer review, the Copy lab (a draft of any organization's promo can be compared; the comparison is saved in
  the console workspace).
- Console only: **Visibility** (platform admins: super admin, admin) and a link to **Promo model → Duplicates** for merges.
- Money: the console sees all of Reporting's money for the promo (orders and revenue over every sales row of its codes),
  as before.

**How it works** (`features/promos/record-scope.ts`). The console's page and actions resolve the promo **by id** with the
platform client and then read and write it **in its owning organization and brand** (`promoScope`): versions, codes,
breakdown, links, files and packages are the owner's rows, never the console workspace's, and never another
organization's. Who may: platform staff with the console's promo permission, `platform.brain.manage`
(`CONSOLE_PROMO_PERMISSION`, the same permission that opens the console's Promo Analyzer; super admins, admins and ops),
checked again by every action. Staff without it (support) are refused with "You do not have permission". On an
organization site nothing changed: an organization still acts only on its own promos ("Platform admins only" ones stay
hidden from it) and opens other organizations' shared promos read-only at `/promo-studio/shared/<id>`; that page and
`/promo-studio/market/<id>` redirect the console to the full record.

**Audit.** Every console write is logged twice (`auditPromoWrite`): in the owning organization's audit log and in the
platform audit log, with the same `action`, `targetType` and `targetId` as the organization's own action (for example
`promo_prediction.requested` on `promo`, `promo_version.created` on `promo_version`, `promo.breakdown.updated`,
`promo.model_fields.updated`, `promo.registry_linked`, `promo.updated`, `promo.deleted`, `promo_file.created` /
`promo_file.removed` on `promo_file`, `package.*` on `promo_package`), plus `via: "console"` (and the owner's
`organizationId` on the platform entry). Visibility changes carry `via: "console"` too.

**AI spend from the console.** The platform started it, so AI usage from the console on another organization's promo
is logged (`logAiUsage`, `ai_usage_logs`) on the **console workspace**, not on the owner: Score now and a draft's score
(`promo.model.*`), Analyze / Re-analyze (`promo.analyze`), the automatic score after that review, and the packager's
research and writing (`packager.research`, `packager.generate`). The row's `metadata` holds
`{ ownerOrganizationId, promoId, via: "console" }` (`PromoScope.chargeTo`, `ai/usage.ts#AiChargeTo`). The owner's own
runs, and the console workspace's own promos, log as before with no metadata.

**Deleting from the console.** Deleting another organization's promo, or a market promo, asks first: a required box
next to **Delete promo** says "This promo belongs to <organization>. Deleting it here deletes it for <organization>
too." (market promos: "every organization can see it"). `deletePromo` refuses without the box ticked
(`record-scope.ts#ownerDeleteWarning`); the audit entries carry `ownerConfirmed: true`.

**Rules that still hold.** Score now runs the normal pipeline (`scorePromoVersion`: one run per promo, the server-wide
concurrency limit, the main OpenRouter/Anthropic key rules) in the owner organization; predictions stay frozen (a new
score adds a prediction, older ones never change; a post-mail score is a backtest).

## Who sees a promo (visibility)

Every promo has one **visibility** (`features/promo-model/visibility.ts`). It replaced the old "sent" rule on
1 December 2026: whether a promo has mailed no longer decides who sees it.

**Draft promos** (`lifecycle = 'draft'`: a promo project's promo before launch, docs/DATA-MODEL.md "Promo projects,
drafts and Copy tools") are not in the Promo Model at all: the directory, collection, pipeline, scoring, results, best
performers, market views and dedupe all leave them out, and nothing from them is taught to the Brain. Their visibility
is fixed at Organization only (source `draft`) until launch; the console shows it read-only and refuses a change.

- **Organization only** (`organization`): only the owning organization sees it (and the console), plus, for a
  promo captured by staff (`ownership` external), the organization its publication (else its publisher) is linked to
  in Publications: a promo of Paradigm Press's publication captured in the console workspace is Paradigm Press's
  promo too. Another organization's own promo is never shown this way (its sharing settings decide). It is in that
  organization's Promo Directory list (opening on `/promo-studio/shared/<id>` with its copy) and its wiki, even with
  the platform sharing switch off (`CollectionRow.linkedToViewer`).
- **All organizations** (`all`): every organization sees it, read-only, in its Promo Directory's one list (marked
  with an eye icon) and on
 `/promo-studio/shared/<id>`: no money, and the copy only when the owner shares it (**Include the copy**). Market
  promos (`ownership` external, captured by staff) are in the one list too, marked market, opening on
  `/promo-studio/market/<id>`; the **Market** tab shows only them.
- **Platform admins only** (`platform`): only the console sees it. It is hidden from every organization, **the owner
  included**: its own directory, the promo's page (and its Word export, files, live analysis and Package pages), the
  Analyzer list, Publishers & gurus, lessons, the best-performers gallery, Copy lab, the head-to-head group, the wiki's
  promos box and organization AI agents (including IRIS rows) leave it out (`visibility.ts#ownerWhere`; the console
  workspace is exempt). Platform agents and the console read it.

**The default** (when no platform admin has chosen), in this order:
1. a market promo (`ownership` external) → All organizations;
2. a promo with a creative code (a `promo_codes` creative row) → All organizations;
3. a linked publication or publisher the reader cannot see (row-level security, deleted, or the publication's
   publisher missing) → Organization only: the rule fails closed, so a hidden or deleted registry row never makes a
   promo All organizations. A deleted publication or publisher counts as not linked;
4. a **captured promo** (`promos.source` starts with `intel-video:` (VidRipper / Intel video), `intel-email:` (Intel
   email Send to Promo Analyzer) or `ispy-` (iSpy Send to Promo Analyzer)) → All organizations: it already mailed
   publicly, so it is shared even when its publication belongs to a PubCommand organization (migration
   `20261202180000_capture_promo_default_visibility`, Stephen, 2 Dec 2026: "VidRipper promos should not be
   organizational only");
5. no publication and no publisher → Organization only;
6. its publication (else its publisher) is linked to a PubCommand organization (registry `linked_organization_id`) →
   Organization only;
7. otherwise (Brownstone, competitors and other houses that are not on PubCommand) → All organizations.


Console-workspace promos follow the same rule (migration `20261201230100_console_promo_default_visibility`, Stephen,
1 Dec 2026: "it doesn't need to be siloed unless those permissions are set that way"). The earlier special default
that made every console promo "Platform admins only" is gone; a platform admin can still set any promo with the
dropdown, and a stored staff choice is kept.

**How it is stored.** `promos.visibility` is NULL and `promos.visibility_source` is `default` until a platform admin
chooses; then `visibility` holds the choice and `visibility_source` is `staff` (a CHECK constraint keeps the two in
step). The default is **computed at read time** by the SQL function `promo_default_visibility(promo_id)` (migration
`20261201200000_promo_visibility`), so it follows every change of links, creative codes and a registry publisher's
organization link at once, with no cached value to recompute and no job to forget. `readPromoVisibility(id)` calls
the function for one promo. The collection read (`collection.ts#readCollection`, for the directory, the shared profile
and the market tab) writes the same rules out over its own joins instead, because calling the function once per row
made the Promo Directory time out with thousands of promos; `collection.test.ts` checks the two agree on every rule,
so **a change to the function must be made in `readCollection` too**. That read also gets 20 seconds instead of
Prisma's 5 (`platformTx(fn, { timeout })`). Organization reads of their own promos filter on the stored column
(`OWNER_VISIBLE`), because only a staff choice can make an organization's promo "Platform admins only".

**Changing it.** Platform admins (super admin, admin: the same people who own the Sharing switch) see a **Visibility**
dropdown in the promo's own settings in the console, never in the Promo Directory table: on the console's promo record
(any organization's promo) under **More → Details → Visibility** (`ui/visibility-setting.tsx`). The promo's header shows a small read-only line
("Visibility: All organizations (default) · Change in settings") that links there. Choosing saves at once
(`visibility-actions.ts#savePromoVisibility`, re-checked on the server). A computed value shows **(default)**; a staff
choice offers **Reset to default (…)**. Each change is audited twice as `promo.visibility_set` on target `promo`: in
the platform audit log and in the owning organization's audit log, with the previous value. Organizations see no new
control.

**The two sharing switches still apply on top of "All organizations"** (both default on):
- Platform: **"Organizations can see other organizations' promos"**, console → Promo Model → **Sharing**
  (`platform_settings` key `promo_model.share_sent_promos`, `{ enabled }`); platform admins only; audited
  `promo_model.sharing_set`. Off: the directory lists only the organization's own promos and every shared read
  returns nothing.
- Per organization: **"Share our promos with other organizations"** (and **"Include the copy"**), organization
  **Settings → General → Promo sharing** (`org_settings.share_sent_promos`, `share_sent_promo_copy`); org admins
  (`settings.manage`); audited `org_settings.promo_sharing_set`. Opting out does not stop the organization seeing
  others' shared promos.

**What another organization sees** of an "All organizations" promo: live, not merged, `internal` or `affiliate`
(external promos are the Market tab), and naming no registry publisher, publication or guru hidden from the viewer
(iSpy "hide from other organizations"; names come from the viewer's view of the registry, `loadPromoRegistryFor`).
Draft versions are never shown to another organization (a draft's version id is ignored; no factors or prediction of
a draft). Title, the owner organization and brand, publisher, publication, guru, creative code, type, Mail date (and
re-mailings), the letter grades and results tier, Reporting's results without money (grade, percentile, lists, first
and last sale), and the copy only when the owner includes it. Never revenue, orders, price or any money, never the
owner's review, results panels, files or Brain notes, and never editing, drafts or scoring. The owner organization's
name is shown (Stephen: organizations should see each other's promos; an owner that opts out is not listed at all).

**How it is read:** platform reads (`platformTx`) with the rules written out in SQL (`collection.ts#readCollection`,
`sharedFor`, `orgView`); row-level security is never widened. `shared.ts#loadSharedPromo` returns null for anything the
list would not show. The market library (`market.ts`) shows organizations only market promos whose visibility is All
organizations (their default). The console reads any promo.

## Publisher and guru are required for every new promo

Every **new promo a person creates** must link a registry **publisher** and **at least one guru** (the promo's editor)
from the Publications registry (`registry-core.ts#checkNewPromoLinks`):

- **Upload promo** (Promo Analyzer → Upload promo, organization sites and the console, `features/promos/actions.ts#createPromo`):
  the form has **Publisher and guru (required)** pickers that cascade in the browser (`ui/new-promo-registry.tsx`;
  the chosen file and pasted copy stay put). Picking a **publication** fills its publisher and its only editor (or its
  only guru). The form cannot be sent without a publisher and a guru, and the server action checks again and refuses
  with a clear message ("Choose the promo's publisher…", "Choose at least one guru…") before saving anything. The
  links are saved as set by staff (`registry_link_source = staff`) and the `promo.created` audit carries them.
- **Agents and MCP tools:** `ispy_send_to_analyzer` (the only agent tool that creates a promo) requires
  `publisher_id` and `guru_ids` (optional `publication_id`) and refuses with a clear error before creating anything.
  An agent that fills the Upload form with `submit_form` goes through the same server check.
- **Exempt (documented):** system jobs that create records from data: the copy import (`promo-model.copy-import`),
  results records (`promo-model.results-records`), the backfill and the console's OxfordHub and Brain-vault imports.
  They link what the data gives and leave the rest to **Needs mapping** and **Unlinked promo fields**. iSpy's and
  Intel's **Send to Promo Analyzer** buttons copy a captured email or video (data, not an upload) and are exempt too;
  the nightly `promo-model.link-registry` job links their text.
- **Older promos** without links are not blocked: they open and can be edited as before. Their page shows **Add
  publisher and guru** (it opens the registry pickers), the console directory flags them **Needs publisher and guru**
  and has the filter **Missing publisher or guru** (`?links=missing`; no registry publisher, or no guru with role guru).

## Where a code's promo goes (`code-placement.ts`)

The jobs that create a promo record from a creative code (`promo-model.results-records`, `promo-model.copy-import`)
place it the same way:

1. **Its sales rows first.** Reporting's `sales_records` rows with that creative code (code key: upper case, letters
   and digits) give its main product: the (affiliate, item code) most of its rows have, with their most common item
   name. A tie at the top decides nothing. The affiliate (an "AF: " prefix removed) is matched to a registry publisher
   by exact name, alias or linked organization name; the publication is that publisher's publication with the item
   code as its pub code, else the one whose name or alias is the item name without its "CODE - " prefix
   (`reporting-products.ts`). The publication's `linked_organization_id`, else the publisher's linked organization,
   is the owner. A publisher linked to no organization sends the code to the console workspace: ownership
   `affiliate` when the affiliate starts with "AF:" (or the publisher is an AFFILIATE), `external` for a COMPETITOR
   (the market library), `internal` otherwise. The pub-code prefix is not used then.
2. **Fallback: the pub-code prefix,** when the sales rows name no registry publisher (no rows, a tie, an affiliate
   that matches nothing): the registry publication with the longest pub code the creative code starts with
   (`publicationFromCreativeCode`) → its organization, else its publisher's; with no organization, the console
   workspace, `external` for a COMPETITOR or AFFILIATE publisher, else `internal`.
3. **Nothing found:** the console workspace, `internal` ("unmapped"; `affiliate` when the sales rows' affiliate starts
   with "AF:").

**Brand:** the publication's Publication Setup brand (`linked_calendar_publication_id`), else its `linked_brand_id`,
else the brand its registry brand (`ispy_brands.linked_brand_id`) links to, else the organization's first brand.
Registry links are set only when the owner organization may see them (`orgRegistry`). Both jobs report the counts per
organization, the console's `external` / `affiliate` / `internal` (unmapped), and `byRule` (sales, prefix, none).
An affiliate name Reporting uses that matches no publisher is never added as an alias automatically: it is listed in
Console → Publications → Publications → **Needs mapping** (job `publications.auto-map`, `docs/DATA-MODEL.md`), and
staff add it under the publisher's **Also called**.

## A record for every promo with results (job `promo-model.results-records`)

Reporting's same-list results (`promo_pulls`) cover creative codes that never got a promo record. The manual job
`promo-model.results-records` (dry run supported: MCP `run_job` with `dryRun`; Usage → Jobs → Run now for the real
run) creates **one promo per such creative code**:

- **Match:** `promo_codes` kind creative by `code_key`, following `merged_into_id`; a code with a live record is
  skipped, a code whose records are all merged into a deleted promo is skipped, and (dedupe's code rule) a code on
  another live promo as an alias or in `promos.promo_code` is skipped for a person. Codes that are not creative codes
  (`isCreativeCodeKey`) are skipped.
- **Organization, brand and ownership:** see "Where a code's promo goes" below (sales rows first, then the pub-code
  prefix).
- **The promo:** title = the creative code only (the page reads the publication name from the link; never a copied name), a creative
  `promo_codes` row, publisher and publication links and the publication's gurus (registry ids, `registry_link_source`
  auto), the type from the pull's bucket as the promo type (resolved the usual way, so the publication's funnel wins),
  `mail_month` from the pull's mail month, else the month of the first sale, `source` results_records, **no versions**
  and no source text. "Copy needed" is computed (no version and no source text); there is no extra column. Its page
  shows **Copy needed: upload or paste the copy** with the result and **+ Add new draft**; the copy import
  (`promo-model.copy-import`) also fills these promos when it has their copy.
- **Safety:** one transaction per promo (with a per-code advisory lock and a re-check that the code is still free), an
  advisory lock for the whole run (a second concurrent run returns `busy`), idempotent (a second run creates nothing),
  never scores and never calls an LLM. Same-title promos in the organization are flagged in `promo_duplicate_flags`
  (never merged). Audited: `promo.created` on the owning organization (metadata `source: results_records`, code key,
  ownership) and a platform summary `promo_model.results_records` with the counts and promo ids.
- **When the real promo arrives later** (a VidRipper capture, a promo email, an upload) with the same creative code
  (spaces and punctuation ignored, e.g. `SEIELONAUG-1` and `SEI ELON AUG - 1`), the placeholder is folded into it
  (`code-placeholders.ts`): right after the promo's codes are saved, and nightly (job `promo-model.fold-placeholders`).
  Only an untouched placeholder folds (source results_records, no copy, no versions, no analyses, no files), and only
  when exactly one other live promo has that creative code. Same organization: folded with `foldPromo` (merged_into_id
  and deleted_at; its results and links follow; old links resolve). A placeholder in the console workspace (no
  organization was found for it) also folds into another organization's promo, but only when their publications agree
  (or one has none). Anything else is flagged in `promo_duplicate_flags` (rule `same_code_placeholder`) for Console →
  Promo model → Duplicates. Both promos are checked again inside the fold's transaction; a placeholder being saved by a
  person is left for the nightly job. Audited: `promo.placeholder_folded` (platform audit with the winner and every
  moved row, and an org audit on the winner), `promo.duplicate_flagged` for flags.

## Jev's role in the Promo Model

Jev (TypeSafe's decision model) is used for **decisions**, not for the prediction:

- **Same promo or not?** When two promos are similar but not identical, Jev gives the probability that they are one creative. The pair is flagged for review in Console → Promo model → Duplicates; nothing is merged automatically.
- **Front-end or back-end?** When a promo has no type, Jev picks one (only when it is at least 80% sure; otherwise a person sets it). See below.
- **BrainChat** uses Jev to route questions and to decide which chats are worth learning from.

Jev does **not** score copy for the prediction. It was tested as a reader on the 158 model promos (Dec 2026): it was the most repeatable reader and matched Claude alone, but averaged with Claude it added +0.01 (noise), and it cannot read a full promo (60,000-character limit). The earlier plan to put Jev in the Promo Analyzer as a second scorer of the old 8 dimensions, a predicted tier and weight fitting is replaced by Promo Model v1 (the old 8 dimensions are retired). Results: `tools/promo-model/reader-compare/RESULTS.md`. Jev is re-tested whenever the model is refitted, through the same comparison.

## Front-end or back-end: who decides

Scoring needs front-end or back-end (the bucket). It is resolved in this order (`registry-core.ts#resolvePromoType`):
1. **Set by staff**: a person's override on the promo (Versions → Scoring details).
2. **From publication**: the funnel of the promo's linked publication in the Publications registry (`ispy_publications.funnel`).
3. **From promo type**: the Analyzer promo type (Front-end, Backend, Mega-Bundle).
4. **Jev guess**: last resort (below).
5. Unknown.

`promos.bucket` stores the resolved value and `promos.bucket_source` (`staff` | `publication` | `promo_type` | `jev`)
says who decided; the promo record shows it next to the type, and the Promo Directory's Type column and filter use it.
It is recomputed when the promo's publication link or the publication's funnel changes, and before scoring; a changed
bucket is audited (`promo.bucket_set` with its source). Choosing "Automatic" in Scoring details clears a staff override.

## Publication types and the model's groups

A publication's type comes from the site-wide list of publication types (`publication_types`, Console → Admin
Settings → Publication types; `docs/DATA-MODEL.md`). Each type says how the Promo Model grades its promos
("Graded by the Promo Model as", `publication_types.model_group`):

| Type (seeded) | Graded as | What happens to its promos |
| --- | --- | --- |
| Front-end (`front_end`) | Front-end | Bucket `front_end`, as before |
| Back-end (`back_end`) | Back-end | Bucket `back_end`, as before |
| Pro (`pro`) | Separate (not graded yet) | No bucket and no grade: "Not graded yet: the Promo Model grades only Front-end and Back-end promos." |
| (any other) | Front-end, Back-end, Separate (not graded yet) or Never graded | Front-end / Back-end: that bucket. Separate / Never graded: no bucket, no grade |

The model keeps exactly two groups. Pro is its own thing: its promos are compared only with other Pro promos, never
with front-end or back-end. The model cannot grade a third group yet, so Pro promos are **not graded yet**:

- `resolvePromoType` gives a promo whose publication's type is its own group or not graded `bucket = null`,
  `bucket_source = 'publication'`, ahead of every other rule (a staff override or Jev guess cannot put it in
  front-end or back-end). `bucketOf` returns no bucket for such a promo (never its Analyzer type).
- Scoring stops before any reading with "Not graded yet: the Promo Model grades only Front-end and Back-end promos."
  (status skipped, nothing spent).
- The nightly same-list pull leaves their codes out (`run-pull.ts#ungradedCodeKeys`: codes of promos with no bucket
  and source `publication`), so they never get a front-end or back-end pull rank, and front-end and back-end ranks
  are computed among those groups only. With no such promos the pull is exactly as before.
- **Results and predictions recorded before a publication became ungraded never count.** Every read that ranks,
  compares or tracks promos leaves out ungraded promos (`ungraded.ts`: promos with no bucket and source `publication`,
  and every code of theirs): the head-to-head group of the product's own promos (`pipeline.ts#ownProductPromos`, which
  also never maps an unknown bucket to front-end), the product average's measured results
  (`extraPastPromos`), the playground's production promos, the tracking report and the backtest data
  (`run-brain.ts#loadTrackedPredictions`, `loadPastResults`), and the nightly fill of predictions' pull ranks
  (`run-pull.ts`: a prediction of an ungraded promo, by its promo or one of its codes, is never filled). With no
  ungraded promos all of these are exactly as before.
- A person cannot give such a promo a front-end or back-end bucket: Scoring details' save refuses it
  (`registry-links.ts#setStaffBucket`, read in the same transaction) and the type is re-resolved after every write.
- The promo record shows the type's name (Pro) with the reason once, in its header, and the "Publication type" field
  is read-only ("Set by its publication's type (Publications)."). The Promo Directory's Tier cell shows "Not graded"
  (the reason in its tooltip), on phones too. The Promo Directory shows Pro in its Type column, and its Type filter
  lists every type (Front-end / Back-end filter by bucket; Pro by the publication's type, read at display time).
  Agent tools (`promo_model_get`, the promo insight tools) add `not_graded` and `publication_type`.
- Changing a type's grading in the console re-resolves the promos of every live publication with that type (audited
  per promo as `promo.bucket_set`). A rename re-teaches the Brain notes of its publications and of their publishers
  and brands; saving without a change re-teaches nothing.
- **Cache lag.** The list is cached per process for a minute (`publication-types/store.ts#loadPublicationTypes`, on
  `globalThis`); a change clears the cache of the process that made it. Other processes (the worker, another web
  instance) can show the old names and gradings for up to 60 seconds. Paths that store a grade do not wait for it:
  `refreshPromoTypes` and `setStaffBucket` read the list inside their own transaction, so a re-grade, a link change or
  a staff choice always uses the current list.

To grade Pro as its own group later the model needs: a Pro pull (Reporting files sales only as FRONTEND / BACKEND, so
the pull would group by the promo's publication type instead of `sales_records.pub_type`, and decide orders vs sales
for Pro), a third percentile distribution and tracking group (pipeline, `promo_predictions.bucket`, tracking and the
backtest tables), and enough measured Pro promos to fit or at least check the model on them. Predictions and frozen
30-day pulls made before a publication became Pro are kept as they were.

## Publisher, publication and gurus come from the Publications registry

A promo links to its publisher (`promos.publisher_ref_id`), publication (`promos.publication_ref_id`) and gurus
(`promo_gurus`, role guru or copywriter) in the Publications registry; names, pub codes and the funnel are read from
there (`docs/DATA-MODEL.md`). The old text fields (`publisher`, `product`, `gurus`) are legacy input only, shown greyed
until linked.
- **Job `promo-model.link-registry`** (nightly, after each `promo-model.backfill`, and Usage → Jobs → Run now): for every
  live, unmerged promo of every organization, fills empty links from the legacy text (publisher by name, alias or its
  organization's name, then by a brand's name or alias, then by an old name of a merged or folded publisher or brand;
  publication by pub code, name or alias, then the creative code's first three letters; gurus by name or alias). A
  publication brings its publisher, and its guru when it has exactly one. Exact or alias matches only: unmatched or
  ambiguous text opens a `registry_link_reviews` row (console → Publications → Unlinked promo fields). Idempotent,
  never overwrites a link, never touches a promo whose links a person set (`registry_link_source = staff`). Audited
  with its counts (`promo_model.registry_linked`). At its end it re-checks the open review rows (below).
- **Re-checking the review list** (`registry-links.ts#recheckOpenReviews`, plan in `planReviewRecheck`): every open
  `registry_link_reviews` row is resolved again with the registry as the promo's organization sees it now (a brand
  added since, an old publisher name, a record created since). Publisher rows go first, so a publication or guru
  resolves under the publisher just found. A row whose text now names one record fills that link only when it is
  empty (a publication brings its publisher, and its guru when the promo has none), closes as `linked`, and the
  promo's type and Brain notes follow. Promos whose links a person set are skipped, and text that now names another
  record than the one already linked stays open (a conflict for staff). Each promo that changed is audited on its
  organization (`promo.registry_linked`, `from: recheck`); a run that closed rows is audited on the platform
  (`promo_model.reviews_rechecked`). It runs at the end of the nightly link job, from the manual job
  **`promo-model.reresolve-reviews`** (Usage → Jobs → Run now or MCP `run_job`; dry run: the counts and up to 25
  examples, nothing written), from **Re-check all** on Unlinked promo fields (platform staff, audited
  `promo_model.reviews_recheck_run`), and after a console save that adds, renames, aliases, merges or folds a
  publisher or brand (only the rows whose text is one of its names; after the response, never failing the save).
- **After a review** finishes, the review's OFFER publisher and product and its INTEL expert fill empty links the same way.
  The review's Brain notes are written after this, and name the promo's publisher, publication and gurus from the links
  with their registry ids (`registry:<type>:<id>`). A kind with no link shows the text of its open review rows marked
  " (unlinked)", then the old text, then the detected text; only guru-role links count as linked gurus (a copywriter
  link does not). The Master Brain sync (`knowledge.promo-sync`, `console/past-data.ts`) builds the same details.
  When the review detects an expert that matches a registry guru, it replaces the promo's automatic guru links (a
  hand-off promo's publication editor, for example); links a person set are never touched.
- **Re-teaching the Brain notes (no AI).** A promo's brand Brain notes (review `promo:<id>`, facts `promo-intel:<id>`,
  copy `promo-copy:<id>`) are rebuilt from its stored current analysis and its links as they are now
  (`features/promos/reteach.ts#reteachPromoNotes`), with the same builder the analyzer uses
  (`features/promos/analysis-notes.ts`), so the same keys are updated in place, never duplicated. It never calls the AI.
  A note whose text would not change is not written; a note a person edited or deleted in the Brain
  (`knowledge_pages.updated_by_id` or `deleted_at` set) is kept; promos without an analysis are skipped; OxfordHub
  imports and console copies only have notes they already have refreshed. Each written note goes on to the Master Brain
  through `teachBrain` → `learnUp` (which keeps Master Brain notes staff edited) and is audited
  `brain.promo_note_retaught` on `knowledge_page` (target id: the note's sourceRef). It runs:
  - after a link change, without failing the change: Save links on the promo record, Link and Create on Publications →
    Unlinked promo fields, Intel's Set publisher (`relinkHandoffPromo`), `linkPromoRegistry` when it set a link (not
    after a review: the analyzer teaches the notes itself right after, and not for brand-new imported promos), and the
    link job for the promos it linked. In a request it runs after the response (`after()`); elsewhere in the
    background;
  - from the job **`promo-model.reteach-notes`** (weekly, Sunday 3:41 AM Eastern, and Usage → Jobs → Run now or MCP
    `run_job`, with a dry run): every live, unmerged promo in pages of 25, idempotent (a second run writes nothing).
    The run log and result give the counts: promos, without an analysis, notes changed (or that would change), unchanged,
    kept (edited by staff), not taught (imports and copies with no note), failed. A real run is audited
    `promo_model.notes_retaught` on target `job`.
- **Hand-off promos** (Intel, VidRipper, iSpy → Promo Analyzer, `handoffLinks`): the publication's one guru or editor
  comes in only when the source named no expert. Named experts that match no guru link nothing and open guru review
  rows when the promo is created.
- **Imports never write the text fields.** The copy import, the console's OxfordHub import (the old review's publisher,
  product and gurus) and the Brain-vault import (the organization and brand names, the folder's pub code) pass their
  text to `linkPromoRegistry` as hints only: a match links by id, the rest opens a review row. None creates a registry
  record.
- **On the promo record** writers change the links with registry pickers (`promo.registry_linked`, organization audit).

## Jev decides the bucket when nothing else does

When nothing above decides front-end or back-end, the pipeline asks **Jev** about the version being scored (`features/promo-model/classify.ts#classifyBucket`): Jev reads the opening ~2,000 words and the
close ~800 words and picks front-end (an acquisition offer to new buyers, usually a low entry price) or back-end
(monetization of existing subscribers: upgrades, premium services, mega-bundles, webinars selling high-ticket services).
Only an answer with confidence 0.8 or more is used: it is stored on the promo's bucket (`bucket_source = jev`) and recorded in the prediction's
parts as `bucketSource: "jev"` with `bucketConfidence`, and the change is written to the organization audit log (`promo.bucket_set`, target `promo`, with the previous value). With Jev not set up, scoring stops before any reading. When Jev is not set up, fails or is unsure, scoring stops with
"Set front-end or back-end (or the promo type) first." as before. Jev never sees results.

## The universal promo record today

The plan is one record per real-world promo that every app reads and writes. Today part of it exists, inside each organization's own promos, and the rest is still to come.

**What exists now**

- **Versions** (`promo_versions`, organization table): the copy the model reads. Each promo gets a primary, live version made from its uploaded text (`source` docx, pdf_text or pasted from the upload type; `copy_hash` is the readers' `copyHash` of the cleaned text, the same text the readers see; `word_count`). Scoring adds versions too, and staff can add drafts on the promo record page.
- **Codes** (`promo_codes`, organization table): exactly one `creative` code per promo (the first code in the promo's Promo code field) and `alias` codes for the rest, plus aliases from the IRIS performance rows linked to the promo. Codes are never invented.
- **Bucket and mail month** on `promos`: front-end or back-end from the Analyzer type (Front-end → front_end; Backend / Mega-Bundle → back_end), and the mail month from Reporting's earliest mail date of the creative code. Only filled where empty.
- **Readings** (`promo_readings`, platform table): every AI reading, keyed by copy hash. The 158 training promos' stored testbed readings are here as platform rows with no organization or promo (`reader_model` `claude-testbed`; parts r1, r2 and opening with rubric versions `r1-v1`, `r2-v1`, `opening-v1`; `code_key` is the training creative key). Their copy hash is of the cleaned full training text; `answers._source` names the testbed file and how the hash was made. Readings are linked to promos by code, not by setting anything on a promo.
- **Model versions** in `promo_model_versions`: `v1` (retired; its predictions stay frozen) and `v1.2` (production for new scoring), each with the artifact hash, the artifact's configuration and its five-period numbers (v1: final +0.618, copy +0.539, copy v3 +0.566, product average +0.479). See **Versions** above.

**How it was filled: job `promo-model.backfill`.** Manual only (the console **Promo model** page → **Fill promo record**, which needs Reporting access and the right to run jobs and is logged as `promo_model.backfill_started` on `job`; or Usage → Jobs → Run now). It goes through every organization, the console workspace included, and is additive and idempotent: a second run creates nothing. It never moves, merges or deletes a promo, analysis, file or note and never changes a promo's organization or brand. Console copies of promos (made by the Past data job) get no versions or codes; they are counted as skipped. Deleted promos and promos with no text are skipped. Each organization that gained rows gets one `promo_model.backfill` audit entry with counts. The job returns counts only, including how many organization promos share a creative code with a training promo. The training readings come from `modules/promo-studio/model/artifacts/training-readings.json`, written offline by `tools/promo-model/export_training_readings.ts` (it reads only the promo number, key, product, bucket and launch date from the results key map, so the file holds no results).

**Still to come (planned, not built)**

- The rest of the Oxford Club catalog (387 promos): the copy import below covers the catalog promos that were matched to a creative code.
- Campaign and list codes from Reporting and files in the bucket.

## Copy import (job `promo-model.copy-import`)

Many creative codes have measured results (`promo_pulls`) but no copy on their promo. The copy import loads plain-text copy that already exists onto the universal promo record, so those promos can be read and backtested later. It is plain text only: no LLM call, and it never scores anything (scoring these old promos would be a backtest, and is done later, on purpose).

**The bundle.** `modules/promo-studio/model/artifacts/copy-import.json.gz` (gzip, 3.1 MB; read from disk at run time, and shipped in the image because the Dockerfile copies the whole repository). **Today it holds only the 158 `testbed_full` scripts**: the full copies in `tools/promo-model/testbed/inputs/promo_copy_full/`, each file number turned into its creative code through `results_only/promo_key_map.csv` (reading only the file number and key columns). It is written offline by `tools/promo-model/export_copy_import.py` (`python3 -I`). Each entry has the code as written in the source, its `codeKey` (`normalizeCode`: upper case, letters and digits only, so "MWL HALF - 1" is `MWLHALF1`, as `promo_codes` and `promo_pulls` store it), the title and publisher text (free text, resolved by the registry, never a record of its own), the source and the text. HTML residue is stripped. The bundle holds no results, scores or labels.

**The Promo Catalog copy is not included.** The importer also understands a second source, `promo_catalog`: the codes in `testbed/inputs/matched.json` that have no full copy, with the text of their Promo Catalog note (the longest "Full text" section) or analysed promo's Source Copy note, from the MTA knowledge vault (`Promo Analysis/`). That text is not in this repository. Adding it takes three steps by someone allowed to copy that text into the repository:

1. Run `python3 -I tools/promo-model/export_copy_import.py --vault "/path/to/vault root"` (the folder that holds `Promo Analysis/`; or set `PROMO_HANDOFF` to the promo-analyzer hand-off folder). Notes without copy (a missing legal final) and texts under 300 words are left out; when a code has both, the full copy wins.
2. Check the printed counts (full copies and catalog copies) and commit the rewritten `copy-import.json.gz`.
3. After the deploy, run the import again (dry run first): only the new catalog codes are added; everything already imported is skipped as the same copy.

**The rules, per code.**

1. **The promo with that creative code** (`promo_codes` kind `creative`), following `merged_into_id` to the surviving promo (a console copy defers to its original):
   - no copy yet (no version with text and no uploaded text): a `promo_versions` row is added, status `live`, `source` `catalog_import` or `testbed_import`, primary (and the promo's current version) when it has none, with the word count and the readers' `copyHash` of the cleaned text, as a draft gets;
   - the same copy (same copy hash, or the same cleaned text by the dedupe rule): skipped;
   - different copy: skipped and listed by code. Copy is never overwritten.
   - A code that is the creative code of two live promos is skipped (`skippedAmbiguous`); one whose promo was merged into a promo that is gone, or deleted, is skipped (`skippedMerged`).
2. **No promo, but the code has a `promo_pulls` row**: one new promo, placed as in "Where a code's promo goes" (its sales rows, then its pub-code prefix; with no organization, the console workspace `pubcommand-console`, its first brand, ownership `affiliate`, `external` or `internal`), with the organization's publisher and publication links set, the title from the source (its publisher text is only a hint for the registry links, never stored on the promo), the promo code, `source` `import:<source>` (so any later scoring counts as a backtest), the mail month from the pull, a `creative` `promo_codes` row (source `copy_import`), the primary live version, and registry links (`linkPromoRegistry`). Before creating, the same checks as the clean-up (`dedupe.ts`) run against every live promo: if the code is already on another promo (an alias, or the Promo code field) or a live promo has the same cleaned copy, nothing is created and the code is listed. Near duplicates in the console brand or The Oxford Group (60%+ text similarity, or the same title) are created and flagged in `promo_duplicate_flags` for a person, exactly as the clean-up flags them. A promo whose publisher is The Oxford Club or Monument Traders Alliance then moves to The Oxford Group with the next clean-up, like any console promo.
3. **No promo and no pull**: skipped (no results to learn from).

A second run adds nothing. Imported promos are never analyzed or scored by the import (`analysis_status` stays `NONE` and `shouldAutoScore` never fires for them).

**Safety.** One run at a time: the run (dry runs too) holds a transaction-level advisory lock on `promo-model.copy-import` for its whole length, and a second run started meanwhile is refused with "already running". A new promo's four writes (the promo, its creative `promo_codes` row, the version and the current-version link) are one transaction, and so is a version added to an existing promo with its current-version link: a failure part-way leaves nothing half-built and counts as an error (nothing is counted as added). Duplicate flags and registry links follow the transaction.

**Audit.** Every promo and version the import creates is audited on the organization that owns it (the organization it was placed in for new promos; the promo's organization for a version added to an existing promo): `promo.created` (target type `promo`) and `promo_version.created` (target type `promo_version`), metadata `{ source: "copy_import" }`, never the text. The run also writes one platform audit entry (below).

**Running it.** Manual only (the schedule slot is a no-op). First a dry run through the platform MCP tool `run_job` with `job: "promo-model.copy-import"` and `dryRun: true`: it decides everything and writes nothing. Read the counts with `list_job_runs` and the job name. Then the same call without `dryRun` (or console Usage → Jobs → Run now, which always runs for real). The real run writes one platform audit entry `promo_model.copy_import` on target `job` (`promo-model.copy-import`) with the counts (matched, through a merge, versions added, promos created, flags opened, skipped: same text, different text, no pull, merged, ambiguous, code on another promo, duplicate text; errors), the listed codes and the ids of every version and promo it made, so it can be reversed by hand. Code: `apps/web/src/features/promo-model/copy-import.ts`.

## Scoring every promo that was never scored (job `promo-model.score-unscored`)

Promos with copy but no prediction (most came in through imports, so they were never scored automatically) are scored by
the job `promo-model.score-unscored` (`apps/web/src/features/promo-model/score-unscored.ts`).

**Who is scored.** A promo that is not deleted or merged, in an organization that is not deleted, whose version to score
(its current version, else its primary version, else its uploaded text when it has no version yet) has at least 200
characters of text, and that has **no prediction for that version** (no prediction at all when it has no version). A
promo with a prediction for an older version but a newer current version is scored on the new version. Scanned copy
with no text is left for Score now.

**How.** Exactly the Score now pipeline (`scorePromoVersion`): the same blind readers and firewall, the same server-wide
limit of two runs at once (`MAX_CONCURRENT_SCORING`), the same advisory lock and the production model version (v1.2).
Two differences: the trigger is `backlog`, which never re-scores (the pipeline stops before any reading when the copy
already has a prediction), and the context is forced to **backtest** (these promos already mailed: no web search, never
counted in tracking; `parts.context` is `backtest`, `parts.trigger` is `backlog`). Each prediction is audited by the
pipeline (`promo_prediction.created` on the owning organization).

**Batches.** A manual run (console **Usage → Jobs → promo-model.score-unscored → Run now**, or MCP `run_job`) starts a
run and scores the first batch; the job's schedule slot (every 10 minutes) scores the next batch while a run is going and
does nothing otherwise. A batch scores up to 10 promos (two at a time) and stops starting new ones after 25 minutes. The
run ends when none are left (`finished`) or at its spend cap (`stopped_cap`); after that, scheduled slots stay idle until
someone starts a new run. The run's progress is kept in the platform setting `promo_model.score_unscored_run`, so a
restart loses nothing; a lease on it keeps two servers from scoring at once. A promo that fails (or is skipped by the
pipeline) is not retried in the same run; the next manual run retries it.

**Spend cap.** Per run, from the platform setting `promo_model.score_unscored` (`{ "capUsd": 150, "batchSize": 10 }` by
default; cap at most $1,000, batch at most 50). The run records actual cost: each new reading's cost as the provider
reports it, else its tokens at the reader model's list price (Claude Opus 5.5: $4 input / $20 output per million
tokens); reused readings cost nothing. A promo starts only when the spend so far, plus the estimate for each promo still
running, plus its own estimate, stays within the cap. The readings' tokens are also logged as usual
(`ai_usage_logs`, feature `promo.model.<part>`; `ai_calls`, feature `promo-model.reader`).

**Dry run.** `run_job` with `job: "promo-model.score-unscored"` and `dryRun: true` writes nothing and reports how many
promos would be scored, by organization, and the cost estimate: the average actual cost of the newest fresh scorings
(up to 30 predictions whose readings were all new, their readings' tokens at list price) when there are at least three,
else an estimate from each promo's copy size (characters ÷ 2.6 per token, two runs of each reading plus the
head-to-head, generous answer sizes; it errs high). Both figures are in the report, with how many promos fit the cap.

**Progress.** Each run's job details (Usage → Jobs, or `list_job_runs` with the job name) show the batch (scored,
failed, skipped, cost, why it stopped) and the run so far: scored, failed with each promo's reason, skipped, remaining,
cost so far against the cap, and the status. The platform audit log has `promo_model.score_unscored.started` and
`promo_model.score_unscored.finished` (or `.stopped_cap`) on target `job` (`promo-model.score-unscored`), with the counts,
cost and failures.

## One promo, one row

One real promo is one row in `promos`. There are no copies: the admin console reads the originals in their own organizations, and nothing copies promos (or their analyses and files) into the console any more (the Past data job `console.past-data` copies only videos and Packager training examples not tied to a promo).

- **Who owns a promo.** `promos.organization_id` is the owner. `promos.ownership` says what it is to the owner: `internal` (the owner's own promo), `external` (a market promo from another publisher, kept in the console workspace `pubcommand-console`, that every organization may read) or `affiliate`. The Oxford Club and Monument Traders Alliance promos belong to The Oxford Group (`oxford-group`), on the brand with the publisher's name.
- **Merged duplicates.** A duplicate folded into the surviving promo keeps its row: `merged_into_id` points at the winner and `deleted_at` is set, so every list (they read live rows only) and the Master Brain sync skip it. Its old link `/promo-studio/<id>` redirects to the winner when the viewer can open the winner's organization (a member, or platform staff with full access; on another organization's site), and otherwise says "This promo was merged into another promo" (`resolveMergedPromo`).
- **Possible duplicates** that code cannot decide go to `promo_duplicate_flags` (platform table) with the rule (`near_text`, `same_title`), a score and status `open` for a person to review. They are never merged automatically.

**The cleanup** (`apps/web/src/features/promo-model/dedupe.ts`), run by the platform agent tool `promo_dedupe` (dry run, then apply with the plan's hash). The tool only plans the console workspace and The Oxford Group; customer organizations are never touched. Text rules only compare promos with at least ~150 words and 1,000 characters of cleaned copy.

1. **Copies** (`copied_from_id` set) fold into their original. A copy whose original is gone is listed as `orphan_copy` and left `internal` in the console.
2. **Console promos whose publisher is The Oxford Club or Monument Traders Alliance** (case, "the", punctuation and the alias MTA ignored) move to The Oxford Group onto the brand with that name, with every row that belongs to them (analyses, files, versions, codes, bulk jobs, training examples, packages with their components, performance rows). If any of those updates fails the whole move rolls back; only a performance row whose code the new brand already has stays behind (reported). Readings, predictions, calendar rows and iSpy sends keep their organization. If The Oxford Group already has the same promo (same cleaned text; the same file name with at least 90% text similarity; or the same creative code with at least 60% text similarity) the console row merges into it instead, and its promo code is copied onto the winner when the winner has none. A shared creative code with different copy is flagged (`same_code`), never merged. Only `promo_codes` creative codes with a real code shape count (5+ letters and digits, never a 3-letter pub code, TBD or NONE). A promo whose brand does not exist is listed (`no_brand`) and left where it is.
3. **Exact duplicates inside one organization** (same cleaned text) fold into one: the promo with a creative code wins, then the one with most analyses, then the older.
4. **Near duplicates** (same brand, 60%+ text similarity by 5-word shingles, or the same title ignoring "- Copy" and the extension) are flagged with the text similarity as the score. After an apply, Jev is asked about at most 50 new flags (each call with a timeout, within an overall time budget): "Are these two the same promo creative (same lead and offer), not just similar?" with the first ~2,500 words of each; its probability replaces the score. Jev is never called while planning, so the plan's hash does not depend on it.
5. **Ownership**: console promos of known market publishers (Paradigm Press, Banyan Hill, Legacy Research, Stansberry Research, Brownstone Research, InvestorPlace, Money Map Press, Behind The Markets, Altimetry, TRADEMONSTER.ai, TrendLabs, Porter & Co., Manward Press, Stocks To Trade, Chaikin Analytics) become `external`. Any other or blank publisher stays `internal` and is listed as `unknown_publisher` for a person to place. The Oxford Group's promos are `internal`.

When a duplicate folds into the winner, the loser's analyses the winner lacks move over (placed before the winner's own, so the winner's current review stays current), files whose content the winner lacks move (renamed "name (2).ext" when the winner already has that name), versions with a copy hash it lacks and codes it lacks move, and every other row that points at the loser (packages, performance rows, training examples, bulk jobs, calendar rows, iSpy sends) is repointed to the winner, except rows the winner cannot take (a unique key), which stay and are reported. Readings and predictions (`promo_readings`, `promo_predictions`) are immutable platform rows and keep their organization id and promo id. Master Brain notes are not changed; the result counts the notes of moved and merged promos as a follow-up. Each step is one short transaction and writes a platform audit entry (`promo.merged`, `promo.moved`, `promo.ownership_set`, `promo.duplicate_flagged`, target `promo`) with the from/to organization and brand ids, the winner, the rule, the previous ownership, every moved row id (`movedIds`: analyses, files, versions, codes and other tables), the analysis version renumbering (`versionMap`), renamed files and the promo code set on the winner, so it can be reversed by hand. A step already done is skipped: running the same plan twice changes nothing.

## Reviewing possible duplicates (console → Promo model → Duplicates)

The **Duplicates** tab (`/promo-model/duplicates`) lists the `promo_duplicate_flags` rows for a person to decide. Staff who can see Reporting can look; deciding needs Master Brain access (`platform.brain.manage`). **Open** shows open flags, highest score first; **Reviewed** shows decided ones with who decided, when and why.

Each flag is a card with the two promos side by side (a platform read: they can be in different organizations): title, organization, brand, publisher, creative codes, created date, word count, number of analyses, the current prediction band, and the first ~300 words of the primary version's text (else the uploaded text). Above them: the rule (`near_text`, `same_title`, `same_code`) and the score, read as Jev's probability that the two are one creative when Jev scored it, else the text similarity (Jaccard of 5-word shingles). The suggested promo to keep is the one the clean-up would pick: first a promo that has a promo project (marked "Promo project: keep this one"; it can never be merged away), then a creative code, then more analyses, then the older.

The reviewer picks the promo to keep and one of:

- **Merge**: the other promo folds into the kept one with the same machinery as the clean-up (`foldPromo` in `dedupe.ts`: analyses, files, versions, codes and other rows the winner lacks move; the loser gets `merged_into_id` and `deleted_at`). Status `merged`.
- **Link as version** (same promo, different version): first the other promo's copy becomes a `promo_versions` row on the kept promo, labelled "Version: <its title>", status **Retired** (default) or **Live**, never primary: its primary version (else its newest) is moved and relabelled, or, when it has none, one is created from its uploaded text. If the kept promo already has a version with the same copy hash, nothing new is made. Then it is merged as above. Status `variant`.
- **Not a duplicate**: nothing moves. Status `not_duplicate`. The clean-up never flags a pair again once it has a flag row in either order, whatever its status, so a decision stands.

Each decision sets `reviewed_by_id`, `reviewed_at` and `reason` (typed by the reviewer, or a default), all in one transaction with the merge (if anything fails nothing changes, and a second click on a reviewed flag is refused). It writes one platform audit entry `promo.duplicate_resolved` on target `promo_duplicate_flag` with the decision, winner and loser, the from/to organization and brand, the version step (its id, whether it was created, its previous promo, label, status and primary flag) and every moved row id (`movedIds`, `versionMap`, `renamedFiles`, `promoCodeSet`), so it can be reversed by hand. Code: `duplicate-review.ts` (list and decisions) and `duplicate-actions.ts` (the server action).

## The firewall

Nothing in the "Promo model" folder, and no result, lesson or Brain note, ever reaches a reader or judge. Reader and judge requests are built only by `buildBlindRequest()` (`readers/firewall.ts`), which takes the cleaned copy, launch month and offer type; a test fails if the readers folder imports results, Brain, rules or tracking code. Learning flows one way: results update the rules notes and the tracking report; nothing flows back into scoring except through a refit and the promotion rule.

## Where things live

- Code: `apps/web/src/features/promo-model` — `overview/` (How the model works), `playground/` (the reader playground), `pull.ts` and `run-pull.ts` (the result), `readers/` (blind readers and the firewall), `rules.ts` (the rules), `tracking.ts` (the report, pure), `brain-notes.ts` (note text), `run-brain.ts` (loading and writing notes), `actions.ts` (Update Brain notes), `artifacts.ts` (the model files and the production version), `versions.ts` (registering versions and experiments at boot).
- Jobs: `promo-model.playground` (every minute; idle unless a playground run is queued), `promo-model.model-watch` (weekly), `promo-model.pull` (nightly, 11:13 PM Eastern), `promo-model.brain` (monthly, 1st at 6:47 AM Eastern), `promo-model.backfill` (manual only; `backfill.ts`; links the registry after), `promo-model.copy-import` (manual only, with a dry run; `copy-import.ts`), `promo-model.results-records` (manual only, with a dry run; `results-records.ts`), `promo-model.score-unscored` (every 10 minutes, idle unless a manual run started it; dry run; `score-unscored.ts`), `promo-model.link-registry` (nightly; `registry-links.ts`; re-checks the review list at its end), `promo-model.reresolve-reviews` (manual only, with a dry run; `registry-links.ts#recheckOpenReviews`), `promo-model.retitle-captures` (manual only, with a dry run; `retitle-captures.ts`: renames VidRipper / Intel video and Intel email promos still titled by their headline to their creative code, audited `promo.updated`), `promo-model.reteach-notes` (weekly, with a dry run; no AI; `features/promos/reteach.ts`).
- The complete collection and sharing: `collection.ts` (the directory's one read), `visibility.ts` (who sees a promo, the Visibility dropdown's save and audits; `visibility-actions.ts`), `sharing.ts` (the two switches), `shared.ts` (the read-only profile), `sharing-actions.ts`.
- Pages: `apps/web/src/app/sites/admin/promo-model` (Tracking with How the model works, Rules, Duplicates, Playground, Sharing), in the console sidebar as **Promo model**; `/promo-studio/shared/<id>` (organization sites) for another organization's promo, read-only; the console opens every promo at `/promo-studio/<id>` with full controls (`features/promos/record-scope.ts`).
- Tables: `promo_predictions`, `promo_pulls`, `promo_readings`, `promo_model_versions`, `promo_model_experiments` (platform tables, `docs/ARCHITECTURE.md`); notes in `main_brain_notes`.
