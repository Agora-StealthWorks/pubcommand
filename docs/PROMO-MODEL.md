# Promo model: prediction, tracking and rules

The promo model predicts how a long-form promo (a sales letter or video script) will sell, from its copy, before it mails. This page says what the model is, the result it predicts, how it is tracked, what the Brain learns from it, and the firewall that keeps results away from the AI readers.

## What the model is

- AI **readers** answer fixed questions about the copy (a full reading, a second reading of the opening and close, an opening reading, and a head-to-head ranking against the same product's earlier promos). They never see results, codes or sales. See `apps/web/src/features/promo-model/readers/README.md`.
- **Code** turns the answers into a score and combines it with the product's past average and the head-to-head ranking. The AI never outputs the final score.
- Every prediction is **frozen** when it is made (`promo_predictions`). A re-score (only from Score now) adds a new row; the first one is the prediction of record. A prediction made after the code's first sale is marked **late** and never judged.
- Every prediction records its **context** (`parts.context`): **pre_mail** when it was made before the promo mailed (a planned mail month this month or later, no sales on its code, no past run start, not an iSpy, Intel or imported promo), otherwise **backtest** (older rows without a context count as backtests). Only pre-mail predictions get web search for timeliness and count in tracking; backtests are shown on the promo with a "backtest, not pre-mail" label and counted apart. A review starts scoring by itself only for a new upload with a planned mail month (its first review); everything else is scored with Score now, so a bulk re-analysis never re-scores old promos.
- Tested on promos it never saw: **+0.62** (Spearman correlation with the result rank, 158 promos). About 40 variants were tried on the same promos, so copy alone is treated as +0.50 to +0.55. Scoring the same promos twice on two halves of their lists agrees at about 0.85: that is the ceiling for any predictor.

## The result it predicts

**Same-list pull**: how a promo sold compared with other promos sent to the same lists, over each list's first 30 days. Front-end promos are judged on orders, back-end promos on sales. The result is shown as a rank from 0 to 1 within front-end or back-end (`pull_rank`). It is worked out every night from Reporting's sales by the job `promo-model.pull` (`docs/REPORTING.md`, Same-list pull). When a code's result is complete (30 days on at least 3 lists) it is frozen, and predictions made before the first sale get its rank. Re-runs (first sale more than 60 days after the mail month) are reported apart and never judged.

## Letter grades

The prediction and the actual result are also shown as a letter grade (A+ … D), only to make them easier to read;
the model and the pull are unchanged (`apps/web/src/features/promo-model/grades.ts`). The band picks the letter: high → A,
middle → B, low → C or D, so a grade always agrees with its band. The percentile within the bucket picks the step:
high A+ (95th+), A (85th+), A-; middle B+ (56th+), B (45th+), B-; low C+ (22nd+), C (11th+), D. An actual result is graded
the same way from its same-list pull rank, banded by thirds. Agents get `grade` next to `band` and in `result`.

## Tracking (console → Promos → Promo Model)

Organizations see a read-only summary of their own predictions under **Promos → Promo Model** (`/promo-studio/model`, `promo.read`; `features/promo-model/org-model.ts`): the model card in plain words, the rules that held, counts of pre-mail predictions and backtests, promos with 30-day results, and band averages once 30 pre-mail predictions are judged. Never revenue or orders.

The **Promo Model** page in the admin console (`/promo-model`, sidebar **Promos → Promo Model**) is for platform staff who can see Reporting (`platform.reporting.view`). Its **Tracking** tab shows, live:

- **Rolling correlation** over the latest 50 measured promos, with a bootstrap 95% range (2,000 resamples, seeded), overall and for front-end and back-end. Below 30 measured promos it says **Not enough yet (n of 30)**.
- **Average result rank by predicted band** (Low, Middle, High), with counts. High should sit clearly above Low.
- **Within product**: the correlation after removing each product's average (products with at least 3 measured promos).
- **Each part on its own**: copy score, product average, head-to-head, and copy plus product average.
- **Coverage** for the month: promos first mailed (from Reporting's mail dates), scored before mailing, scored late, with 30-day results, re-runs, and backtests (counted apart). Coverage, the late share, every correlation, the bands and the rules' live evidence use pre-mail predictions only.
- **Biggest misses**: the five promos furthest above and below their prediction (measured this month, or the latest 50 when none were).
- **Alarms**: rolling correlation below +0.35 on 50 or more promos, or its range includes zero; copy adds nothing over product average two months running; High band not above Low; more than 20% of the month's promos scored late; reader drift (the 20-promo monthly re-read, shown as "not checked" until it is built).

Every number shows the count behind it. Ranks and correlations only: never revenue.

## How the model works (top of the Tracking tab)

The Tracking tab opens with **How the model works** (`features/promo-model/overview/`), built at runtime from `promo_model_versions` and the model artifacts:

- **A diagram** of the flow: promo copy (PDF, Word, screenshots) → vision transcription when there is no text → clean text (codes, file name and title stripped) → the **blind zone** (full reading, second reading of learned questions and timing, opening reading of the first ~170 words, head-to-head judge; readers get only the cleaned copy, launch month and offer type) → the counted traits (code, no AI; the number comes from the production artifact) → the copy score (ridge for the two readings, random forest for the opening reading and the traits, added as ranks) → product average and head-to-head → **final = copy + 2 × product average + 2 × head-to-head** (weights from the artifact) → percentile within front-end or back-end → band (thirds) → letter grade → after mailing, the same-list pull (first 30 days) compared with the frozen prediction, feeding tracking and the Brain, one way only.
- **Latest results**: each model version's five-period test (Spearman, final score and each part, with front-end and back-end), read from the artifact's `validation` block or the version's `metrics` (any of the usual shapes). Parts v1 does not store come from the documents (`overview/validation.ts` `V1_DOC_VALIDATION`: RESULTS.md Part 2 and reproduce.py), and the page says where each number comes from. Below it: the live number so far (pre-mail predictions against the 30-day result, with n, and "not enough yet" under 30) and a one-line meaning of Spearman +0.62 (the better seller of two promos is picked about 7 times in 10).
- **What it is made of**: each part's weight and number of inputs, from the production artifact.

## Reader playground (Promo Model → Playground)

The **Playground** tab (`/promo-model/playground`, same permission as the page: `platform.reporting.view`) lets staff try other AI models as the readers and see whether the model would predict sales better with their answers. Promo analysis only. Code: `apps/web/src/features/promo-model/playground/`.

- **Pool.** Every promo with copy and a measured same-list pull, one per creative code (`sample.ts`): the 158 testbed training promos (full copy from `tools/promo-model/testbed/inputs/promo_copy_full`, shipped in the image; baseline answers from `artifacts/training-readings.json`; the testbed's head-to-head groups) plus live, unmerged production promos whose current or primary version has text and whose creative code has a frozen 30-day pull (not re-runs, not training codes). A production promo is usable once it has the production reader's stored readings (r1, r2, opening); the page shows the pool size ("N promos have copy and a result") and how many can be used now. Production promos have no stored head-to-head group, so that part is 0 for them on both sides.
- **Picks.** A reader per part (full reading, second reading, opening reading, head-to-head judge): an OpenRouter model id from a list of current Claude (Opus 5.5, Sonnet 5.5, Fable 5.2, Haiku 5.5), Gemini (4 Carbon, 4 Neon, 4 Hydrogen), GPT (6.2 Astra, 6.2 Sol, 5.5) and DeepSeek (V4 Pro, V4.1 Flash) models plus any new ones the watch found, or **Keep the production readers' stored answers** (no cost). Default: the production reader (`anthropic/claude-opus-5.5`, the model production calls as `claude-opus-5-5`). When a run starts every id is checked against OpenRouter's live model list (exists, takes a strict JSON schema, has room for the part's largest request).
- **Two stages.** **Screening** (a checkbox, on by default): about 20 promos, one run; reports only agreement with the production readers' answers (mean per-question rank correlation and exact-match rate; the judge: rank agreement with the stored ranking). It never reports a sales correlation: 20 promos are far too few. **Full test**: the whole pool by default, two runs per promo, at least 60 promos (fewer shows a warning), the five-period time split. Only the full test counts.
- **The five-period test** (`fit.ts`, a TypeScript port of `tools/promo-model/common.py` and `reproduce.py`): for each date (2025-01, 2025-07, 2025-10, 2026-01, 2026-04) every part is refitted on the promos launched before it (StandardScaler + RidgeCV with the exact leave-one-out choice of alpha; random forests of 500 trees, at least 4 promos per leaf, a third of the features per split; product average with k = 3; ph by least squares on the leave-one-out product mean and the head-to-head score), the later promos are scored (copy = sum of the four part ranks, final = copy + 2 × rank(product average) + 2 × rank(ph); weights and inputs from the production artifact, so a version that drops traits drops them here too), and Spearman with the actual pull is averaged over the five dates, with front-end and back-end (subsets of at least 12). The same is done with the production readers' stored answers on the same promos (the baseline). On the testbed's stored readings the port gives final +0.610 against Python's +0.618 (copy +0.538 and product average +0.479 match; the forests differ only by random seed), checked in `fit.test.ts`. The page shows the test promos per period.
- **Noise and winners.** A difference under 0.05 from the baseline is shown grey as "within noise" (the reader-compare rule). A run is marked **beats production** only when its final score is more than 0.05 better and it wins on at least 4 of the 5 periods. The page shows how many reader combinations have been tried (plus about 71 variants before the playground) as a multiple-comparison warning, and each run's self-agreement (run 1 against run 2: median per-question rank correlation; the judge: rank agreement).
- **Leaderboard.** Full tests: readers, n, final ρ (front-end, back-end), Δ final, copy ρ, Δ copy, each part's ρ, self-agreement, actual cost per promo and median seconds per reading (OpenRouter's reported cost and the measured round trip), date and status. Screening runs have their own table.
- **Cost.** The page shows the estimate for both stages before a run. Each request is built with the real `buildBlindRequest`, so its size is exact; characters become tokens at 2.6 per token (measured on Opus 5.5's readings of these promos; other tokenizers count fewer) and each answer counts a generous fixed size (full reading 1,500, second 1,200, opening 300, judge 2,500 tokens), priced at the model's live OpenRouter price, times the runs. Rule of thumb on the page: one full pass of a top model over all 158 full scripts is about 2M input tokens (about $30–35 at $16 per million) and two full runs need about $70, so a full test of a top model needs a platform admin to raise the cap. A confirm click names the cost; the server recomputes it and refuses the run if it changed.
- **Spending limits.** A cap per run ($50; a platform admin, role super admin or admin, can raise it for one run, up to $500) and a **monthly budget** (platform setting `promo_model.playground`, default $50, set by platform admins on the page, audited as `promo_model.playground_budget_set`). Month-to-date spend counts finished runs at their actual cost and runs still reading at their estimate. The job also stops reading when a run's actual cost reaches its cap.
- **The job.** A run is a `promo_model_experiments` row (config: kind `reader_playground`, stage, picks, sample keys, pool size, groups, runs, estimate, cap, model version; metrics: status queued, running, done, failed or stopped, actual cost, latencies, the answers and the results; `n` = promos scored; `tried_count` = distinct reader combinations tried so far). The job `promo-model.playground` (every minute, idle when nothing is queued) claims one run with a lease, reads for up to ten minutes per tick through `runReading` with `via: "openrouter"` (the same `buildBlindRequest`, answer checks and head-to-head shuffling as production; at most 4 requests at once, one start every 3.5 seconds), saves progress, and scores the run when all readings are in. Starting a run is audited as `promo_model.experiment_started` on `promo_model_experiment`. Prompts are never stored or logged; only answers are kept, and readers never see results (the firewall test still covers `readers/`).
- **New-model watch.** The weekly job `promo-model.model-watch` (Mondays) reads OpenRouter's public model list and remembers what it has seen (platform setting `promo_model.model_watch`). Models new since the last check from Anthropic, Google, OpenAI and DeepSeek, or from any maker with a context of 200,000 tokens or more, that take a strict JSON schema, appear under **New models to try** with prices for 90 days, and are audited as `promo_model.new_models_found`. It never starts a paid test.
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

- **Who can read what.** An organization reads its own promos. **Market promos** (`external`, not deleted, not merged)
  are readable by every organization with Promo Analyzer access (`promo.read`) as a shared swipe library. Only the owner
  organization (and console staff, in the console workspace) can edit a promo, add drafts or score it.
- **Where people see them.** Promo Analyzer's promo list has two chips, **Ours** and **Market** (`?scope=market`, with
  the same search plus Front-end / Back-end). A market row opens `/promo-studio/market/<id>` (organization sites and the
  console): the promo record, read-only, under the line "Market promo · captured by PubCommand staff · read-only". It
  shows the headline, the prediction, the breakdown, copy factors and versions; no review, results, files or actions.
- **What a market read returns.** `features/promo-model/market.ts`: `listMarketPromos({ query, product, bucket, band,
  hasCopy, limit, offset })` returns title, publisher, experts, product, creative code, bucket, promo type, first mail
  month, the current prediction's band and percentile, and the newest pull rank of the creative code, plus the total.
  It never returns money (revenue, orders, price, sales). `loadMarketPromoView(id)` loads the owner's record view with
  scoring turned off, and only for an external promo. Both read through `platformTx` and only read.
- **Merged promos are never listed.** Every promo list and count (the Promo Analyzer list, Directory, Lessons,
  Performance, best performers and real-world scores, the wiki's promos box, BrainChat's promo tools, the head-to-head
  groups, package examples) filters `merged_into_id IS NULL`. Opening a merged promo's own id still works.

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

## Publisher, publication and gurus come from the Publications registry

A promo links to its publisher (`promos.publisher_ref_id`), publication (`promos.publication_ref_id`) and gurus
(`promo_gurus`, role guru or copywriter) in the Publications registry; names, pub codes and the funnel are read from
there (`docs/DATA-MODEL.md`). The old text fields (`publisher`, `product`, `gurus`) are legacy input only, shown greyed
until linked.
- **Job `promo-model.link-registry`** (nightly, after each `promo-model.backfill`, and Usage → Jobs → Run now): for every
  live, unmerged promo of every organization, fills empty links from the legacy text (publisher by name or its
  organization's name; publication by pub code, name or alias, then the creative code's first three letters; gurus by
  name or alias). A publication brings its publisher, and its guru when it has exactly one. Exact or alias matches
  only: unmatched or ambiguous text opens a `registry_link_reviews` row (console → Publications → Unlinked promo
  fields). Idempotent, never overwrites a link, never touches a promo whose links a person set
  (`registry_link_source = staff`). Audited with its counts (`promo_model.registry_linked`).
- **After a review** finishes, the review's OFFER publisher and product and its INTEL expert fill empty links the same way.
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
- **Model version** `v1` in `promo_model_versions`: production, with the artifact hash, the artifact's configuration and the backtest metrics (final +0.618, copy v3 +0.566, product average +0.479).

**How it was filled: job `promo-model.backfill`.** Manual only (the console **Promo model** page → **Fill promo record**, which needs Reporting access and the right to run jobs and is logged as `promo_model.backfill_started` on `job`; or Usage → Jobs → Run now). It goes through every organization, the console workspace included, and is additive and idempotent: a second run creates nothing. It never moves, merges or deletes a promo, analysis, file or note and never changes a promo's organization or brand. Console copies of promos (made by the Past data job) get no versions or codes; they are counted as skipped. Deleted promos and promos with no text are skipped. Each organization that gained rows gets one `promo_model.backfill` audit entry with counts. The job returns counts only, including how many organization promos share a creative code with a training promo. The training readings come from `modules/promo-studio/model/artifacts/training-readings.json`, written offline by `tools/promo-model/export_training_readings.ts` (it reads only the promo number, key, product, bucket and launch date from the results key map, so the file holds no results).

**Still to come (planned, not built)**

- Importing the Oxford Club catalog (387 promos) and the 158 training promos as versions with codes.
- Campaign and list codes from Reporting and files in the bucket.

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

Each flag is a card with the two promos side by side (a platform read: they can be in different organizations): title, organization, brand, publisher, creative codes, created date, word count, number of analyses, the current prediction band, and the first ~300 words of the primary version's text (else the uploaded text). Above them: the rule (`near_text`, `same_title`, `same_code`) and the score, read as Jev's probability that the two are one creative when Jev scored it, else the text similarity (Jaccard of 5-word shingles). The suggested promo to keep is the one the clean-up would pick: a creative code, then more analyses, then the older.

The reviewer picks the promo to keep and one of:

- **Merge**: the other promo folds into the kept one with the same machinery as the clean-up (`foldPromo` in `dedupe.ts`: analyses, files, versions, codes and other rows the winner lacks move; the loser gets `merged_into_id` and `deleted_at`). Status `merged`.
- **Link as version** (same promo, different version): first the other promo's copy becomes a `promo_versions` row on the kept promo, labelled "Version: <its title>", status **Retired** (default) or **Live**, never primary: its primary version (else its newest) is moved and relabelled, or, when it has none, one is created from its uploaded text. If the kept promo already has a version with the same copy hash, nothing new is made. Then it is merged as above. Status `variant`.
- **Not a duplicate**: nothing moves. Status `not_duplicate`. The clean-up never flags a pair again once it has a flag row in either order, whatever its status, so a decision stands.

Each decision sets `reviewed_by_id`, `reviewed_at` and `reason` (typed by the reviewer, or a default), all in one transaction with the merge (if anything fails nothing changes, and a second click on a reviewed flag is refused). It writes one platform audit entry `promo.duplicate_resolved` on target `promo_duplicate_flag` with the decision, winner and loser, the from/to organization and brand, the version step (its id, whether it was created, its previous promo, label, status and primary flag) and every moved row id (`movedIds`, `versionMap`, `renamedFiles`, `promoCodeSet`), so it can be reversed by hand. Code: `duplicate-review.ts` (list and decisions) and `duplicate-actions.ts` (the server action).

## The firewall

Nothing in the "Promo model" folder, and no result, lesson or Brain note, ever reaches a reader or judge. Reader and judge requests are built only by `buildBlindRequest()` (`readers/firewall.ts`), which takes the cleaned copy, launch month and offer type; a test fails if the readers folder imports results, Brain, rules or tracking code. Learning flows one way: results update the rules notes and the tracking report; nothing flows back into scoring except through a refit and the promotion rule.

## Where things live

- Code: `apps/web/src/features/promo-model` — `overview/` (How the model works), `playground/` (the reader playground), `pull.ts` and `run-pull.ts` (the result), `readers/` (blind readers and the firewall), `rules.ts` (the rules), `tracking.ts` (the report, pure), `brain-notes.ts` (note text), `run-brain.ts` (loading and writing notes), `actions.ts` (Update Brain notes).
- Jobs: `promo-model.playground` (every minute; idle unless a playground run is queued), `promo-model.model-watch` (weekly), `promo-model.pull` (nightly, 11:13 PM Eastern), `promo-model.brain` (monthly, 1st at 6:47 AM Eastern), `promo-model.backfill` (manual only; `backfill.ts`; links the registry after), `promo-model.link-registry` (nightly; `registry-links.ts`).
- Pages: `apps/web/src/app/sites/admin/promo-model` (Tracking with How the model works, Rules, Duplicates, Playground), in the console sidebar as **Promo model**.
- Tables: `promo_predictions`, `promo_pulls`, `promo_readings`, `promo_model_versions` (platform tables, `docs/ARCHITECTURE.md`); notes in `main_brain_notes`.
