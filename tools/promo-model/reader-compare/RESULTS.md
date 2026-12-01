# Reader-model comparison, rubric 2 (Promo Model v1)

Run 2026-11-30, following Part 1 of `testbed/CLAUDE_CODE_INSTRUCTIONS.md` (Steps 1-4). 158 promos, rubric 2 (lead-and-close
excerpts), two runs per model. Full output of the comparison: `analysis_output.txt` (from `analyze.py`).

**Confidential**: the answer files hold reader answers only (no sales results), but the pack they belong to is internal.

## Baseline (Step 1)

`compare_reader.py` on Claude's own answers: agreement +1.00; rubric 2 mean **+0.39**, rubric 1 mean **+0.44**. Matches the
testbed, so the harness works.

## How the readers were run

- **Gemini 4 Carbon** (`google/gemini-4-carbon`, OpenRouter). `~google/gemini-pro-latest` ("latest model in the Gemini Pro
  family") resolves to it on 2026-11-30; the id was pinned. Chat completions, temperature 0, seed 0, one promo per request,
  no tools, no web, strict JSON schema with exactly the rubric 2 keys. The system prompt is the app's API prompt
  (`apps/web/.../promo-model/readers/rubrics.ts` `R2_SYSTEM`, exported by `export_r2_prompt.ts`; its questions are
  RUBRIC2.md word for word, checked). The promo excerpt goes in the user message between `<promo>` tags.
  All 316 replies parsed to exactly the rubric 2 keys (0 extra keys, 0 failures). Served by Google / Google AI Studio.
- **Jev** (`jev-latest`, answered by `jev-1.14.0`, TypeSafe `/v1/systemone`). One request per promo: the excerpt as
  `state` (max 18,004 characters, none truncated), one question per rubric 2 key. 0-3 keys are 4-level `score` questions,
  `timely`/`overall2` 10-level `score` questions, `t_known` a `noul`; instructions are RUBRIC2.md's line for each key and
  level texts its anchors. Answer = expected value; level probabilities kept in `_p_<key>`. 316/316 answered.
- Scripts: `testbed/model_compare/run_reader_openrouter.py` (fixed and tested), `testbed/model_compare/run_reader_jev.py`.
  Both read only the rubric and `inputs/promo_copy_excerpts/`; both resume from their output file.
  `compare_reader.py` gained `--base` (for repeat-run agreement) and ignores `_` metadata keys.

## The table (Step 4)

Means of the five cuts. Per-run values in brackets (run 1 / run 2); the main figure averages the two runs' answers.

| Model | Repeat-run agreement | Agreement with Claude | Alone (mean of 5 cuts) | Averaged with Claude | Cost per 158 promos |
|---|---|---|---|---|---|
| Claude (baseline, `round2_reading_raw.jsonl`) | stored answers: one run; Opus 5.5 re-read +0.94 (see Part 2) | +1.00 | **+0.39** | n/a | n/a (original agent readings) |
| Gemini 4 Carbon | **+0.96** | +0.85 (0.85 / 0.85) | **+0.48** (+0.49 / +0.46) | +0.45 (+0.46 / +0.43) | **US$2.68** (actual, OpenRouter-reported: $2.79 / $2.56) |
| Jev (jev-1.14.0) | **+0.99** | +0.73 (0.73 / 0.74) | +0.40 (+0.42 / +0.40) | +0.42 (+0.42 / +0.42) | 1.37M input tokens; price not published to us (output tokens free) |

Agreement = median per-question rank correlation. Lowest agreement with Claude: Gemini on `t_saturated` (+0.51) and
`t_mood_fit` (+0.57); Jev on `overall2` (+0.07), `t_mood_fit`, `timely` and `t_saturated` (+0.16 to +0.28). Jev's
construction (`x_*`) answers track Claude well; its overall and timeliness judgements do not.

### Later cuts only (2025-07, 2025-10, 2026-01, 2026-04)

| Model | Alone | Averaged with Claude | Claude alone |
|---|---|---|---|
| Gemini 4 Carbon | **+0.48** (+0.50 / +0.47) | +0.45 (+0.47 / +0.45) | +0.42 |
| Jev | +0.39 (+0.41 / +0.39) | +0.42 (+0.43 / +0.42) | +0.42 |

Without the timeliness questions (construction + `overall2` only, both models' runs averaged): Claude +0.37, Gemini alone
+0.46, averaged +0.43; Jev alone +0.41, averaged +0.41. Gemini's lead does not come from the timeliness answers.

## Hindsight check

Launch months come from the excerpt headers (`LAUNCH MONTH:`), the text the readers saw. Each model's knowledge cutoff was
estimated from its own `t_known` answers: the first launch quarter where it mostly says the month is past its knowledge.
Score = rank correlation of the reader's `overall2` (and `timely`) with pull rank, on the same promos for Claude as a control.

| Model | Estimated cutoff | n before / after | `overall2` before / after | Claude on the same promos | `timely` before / after | Claude |
|---|---|---|---|---|---|---|
| Gemini 4 Carbon | about 2025-04 (t_known 1.00 through 2025Q1, 0.33 in 2025Q2) | 78 / 80 | +0.25 / +0.35 | +0.25 / +0.26 | +0.17 / +0.20 | +0.16 / +0.16 |
| Jev | no clear cutoff (t_known falls smoothly from 0.7 in 2022 to 0.2 in 2026); first quarter under 0.5 is 2024-07 | 61 / 97 | +0.07 / -0.07 | +0.03 / +0.35 | +0.10 / -0.06 | -0.00 / +0.24 |

Gemini does **not** do better on promos it could know the outcome of; it does slightly better on the later ones, as Claude
does. No hindsight discount. Jev's overall and timeliness answers carry no signal before or after, so there is nothing to
discount; its useful part is the construction answers.

## Decision (rules from Step 4)

- **Second reader: no.** Averaged-with-Claude beats Claude alone (+0.415) on the later cuts by +0.04 for Gemini (+0.455;
  per run +0.05 / +0.03) and +0.01 for Jev, both short of the "more than 0.05" rule. Step 5 (re-fit with a fifth copy sub-model) is not triggered.
- **Repeat-run agreement**: Jev +0.99 is the most repeatable, Gemini +0.96 close behind. Claude's was measured in Part 2
  (Opus 5.5 via the API: +0.94 run vs run, +0.86 vs the stored answers).
- **Gemini 4 Carbon alone** beat Claude alone by +0.09 over all five cuts and +0.06 on the later cuts, on both runs and
  without the timeliness questions. That is just over the noise line on the later cuts, so it is not a declared winner, but
  it is worth a follow-up: measure Claude's repeat-run agreement, then test Gemini **in place of** Claude for reading 4b in
  the full model (`MODEL_SPEC.md` section 7, number to beat +0.62) before any switch.
- **Jev** matches Claude alone (+0.40 vs +0.39) at the lowest cost and highest repeatability, but adds nothing averaged
  with Claude and its `overall2`/timeliness answers are noise. Not recommended as a rubric 2 reader.

## Spend

OpenRouter (actual, from the API's `usage.cost`): Gemini runs $2.79 + $2.56, dry run $0.05, one alias probe < $0.01:
**about US$5.40**. Jev: 2,734,444 billable input tokens over 316 requests plus 25,484 in the dry run; TypeSafe's price
was not reachable from this environment, so its dollar cost is not known here. The pre-run projection (Gemini about
$5.60; Jev under $10 even at $3 per million input tokens) was under the $25 cap.

---

# Part 2 (2026-12-01): Claude repeat-run, Gemini full and opening readings, full-model re-fit

Readers run with `testbed/model_compare/run_reader_openrouter.py` (now `--rubric 1|2|opening`), temperature 0, seed 0, one
promo per request, no tools, no web, strict JSON schema. System prompts and schemas are the app's API prompts
(`apps/web/.../promo-model/readers/rubrics.ts` `R1_SYSTEM`, `R2_SYSTEM`, `OPENING_SYSTEM`), exported by `export_prompts.ts`
(r2 output is byte-identical to the Part 1 export). Inputs: r1 = `inputs/promo_copy_full` (13 promos over 14,000 words already
hold first 9,000 + last 5,000 words with the app's omitted-middle marker); r2 = `inputs/promo_copy_excerpts`; opening = first
170 words of the full copy cut the way `excerpts.ts openingText` does. No reader process read the key map, study sets or pulls.
All 948 replies parsed with exactly the schema keys, 0 failures. Re-fit: `refit.py` (output `refit_output.txt`,
`refit_results.json`); it rebuilds 4a/4b/4c from answer files exactly as `common.py` does (asserted equal for Claude's
answers) and reproduces production at **+0.618**.

## 1. Claude repeat-run (rubric 2)

Model: `anthropic/claude-opus-5.5` (newest Opus on OpenRouter; served by Claude Platform on AWS), two runs. Which Claude
produced the stored answers is not recorded in the pack (agent readings from files), so this is "closest available", not the
same reader.

| Rubric 2 reader | Repeat-run agreement | Agreement with stored Claude | Alone, 5 cuts | Alone, later cuts |
|---|---|---|---|---|
| Stored Claude | n/a (one run) | +1.00 | +0.39 | +0.42 |
| Claude Opus 5.5 (API) | **+0.94** | +0.86 / +0.86 | +0.34 / +0.32 (mean of runs +0.33) | +0.34 / +0.32 (+0.33) |
| Gemini 4 Carbon (Part 1) | +0.96 | +0.85 / +0.85 | +0.49 / +0.46 (+0.48) | +0.50 / +0.47 (+0.48) |

Gemini agrees with the Opus 5.5 re-read at +0.80 / +0.82. Run-to-run noise in the alone backtest is about 0.02 for both
models; changing the Claude reading set-up (stored agent reading to API Opus 5.5) moved it by -0.06. So Gemini's rubric 2 edge
(+0.09 over stored Claude, +0.15 over API Opus 5.5) is beyond run-to-run noise, but it is the same size as a reader set-up
change, and (below) it does not carry into the full model.

## 2. Gemini full reading (rubric 1) and opening reading

| Part | Gemini repeat-run agreement | Agreement with Claude | Claude alone (5 cuts / later) | Gemini alone (5 cuts / later) |
|---|---|---|---|---|
| r1, full reading (ridge, `compare_reader.py --rubric 1`) | +0.88 (categories same on 92-99%) | +0.69 / +0.69 | +0.44 / +0.43 | +0.34 / +0.32 (run 1), +0.30 / +0.30 (run 2) |
| Opening, 4c (random forest, 2 runs averaged) | +0.93 | +0.69 / +0.69 (lead type same on 61%) | +0.39 / +0.40 | +0.29 / +0.32 |

Gemini is clearly weaker than Claude on the full reading and the opening reading (-0.08 to -0.12 alone). Caveat for the opening:
Claude's stored opening reading came from `blind_leads.txt`; Gemini read the app's `openingText` cut of the same copy, which may
differ slightly at the edges.

## 3. Full model re-fit (MODEL_SPEC section 7)

4d traits, product average and head-to-head (Claude's stored rankings) unchanged. Gemini = its two runs averaged per question
(categories as shares). "Averaged" = Claude and Gemini weighted equally per question. Within = per cut, prediction and pull rank
minus their product means among test promos of products with 3+ test promos (n 55/39/34/28/15), mean over cuts; this is a
per-cut version of the spec's within-product check, so compare rows with each other, not with the spec's pooled figure.

| Variant (final score) | 5-cut mean | Later cuts (2025-07+) | Front-end | Back-end | Within product | Copy score only (5 cuts) |
|---|---|---|---|---|---|---|
| **Production** (Claude r1, r2, opening) | **+0.618** | **+0.619** | +0.56 | +0.44 | +0.35 | +0.54 |
| Noise reference: Opus 5.5 re-read for r2 | +0.602 | +0.599 | +0.52 | +0.43 | +0.32 | +0.52 |
| Gemini r2 only | +0.619 | +0.615 | +0.55 | +0.47 | +0.35 | +0.54 |
| Gemini r1 only | +0.604 | +0.603 | +0.51 | +0.45 | +0.29 | +0.50 |
| Gemini opening only | +0.623 | +0.627 | +0.55 | +0.43 | +0.33 | +0.53 |
| **Gemini for r1 + r2 + opening** | +0.613 | +0.611 | +0.51 | +0.46 | +0.27 | +0.50 |
| same, Gemini run 1 only / run 2 only | +0.619 / +0.601 | +0.614 / +0.604 | +0.53 / +0.50 | +0.43 / +0.45 | +0.30 / +0.25 | +0.53 / +0.49 |
| **Averaged Claude + Gemini, r1 + r2 + opening** | +0.622 | +0.621 | +0.55 | +0.46 | +0.31 | +0.53 |
| Averaged Claude + Gemini, r2 only | +0.615 | +0.612 | +0.56 | +0.45 | +0.34 | +0.54 |

Every variant lands within 0.02 of production on both the five-cut and the later-cut mean. The spread from merely re-reading
rubric 2 with another Claude (-0.016) or re-running Gemini (run 1 vs run 2: 0.018) is as large as any difference between
readers. Swapping all three readings to Gemini lowers the copy score (+0.54 to +0.50), front-end (+0.56 to +0.51) and
within-product (+0.35 to +0.27); the product average and head-to-head parts hide most of that in the final score.

**Variants tried on these 158 promos**: about 40 before the reader comparison, about 8 in Part 1 (two models, alone and
averaged, runs, no-timeliness and hindsight cuts) and 9 full-model re-fits plus 6 single-part backtests here: **about 63**.
With that many looks, the best of them (+0.622 / +0.627) is expected to be optimistic. Noise rule: a gap under 0.05 is
noise. No variant comes within 0.05 of a real gain.

## Recommendation

**Keep Claude** for the full reading, the second reading and the opening reading. Do not switch to Gemini and do not average.

- Promotion rule (plan section 8): a candidate replaces production only if it beats it by more than 0.05 on the later cuts and
  then holds on live pre-mail promos. Best later-cut gain here: +0.008 (Gemini opening only), +0.002 (averaged all three).
  Nothing qualifies, so nothing is named a candidate config.
- Gemini's rubric 2 advantage on its own is real beyond run-to-run noise but adds nothing to the full model, and Gemini is
  weaker on rubric 1 and the opening (-0.10 alone), which hurts front-end and within-product.
- One practical finding for production: the stored Claude answers are not exactly what the API reader gives today (Opus 5.5
  agrees +0.86 with them and is 0.06 weaker alone on rubric 2; full model +0.602 with its r2). When the app starts storing API
  readings, re-fit the v1 model on API answers before freezing scores, and keep comparing new readers on live promos rather than
  on these 158 again.

## Spend (Part 2)

OpenRouter actual (`usage.cost` per reply): Claude Opus 5.5 rubric 2 $7.73 + $7.78; Gemini rubric 1 $7.80 + $6.20; Gemini
opening $1.73 + $1.76; dry runs $0.18: **about US$33.2** (key usage moved from about $5.4 to $38.8 over both parts). Projection
before the runs: about $30 (Opus r2 about $7 per run, Gemini r1 about $6.2 per run, opening about $1.2 per run), under the $45 cap.
