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
| Claude (baseline, `round2_reading_raw.jsonl`) | not measured (no Claude re-read was run) | +1.00 | **+0.39** | n/a | n/a (original agent readings) |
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
- **Repeat-run agreement**: Jev +0.99 is the most repeatable, Gemini +0.96 close behind. Claude's was not measured; that
  needs one Claude re-read of the 158 (about the same size as a Gemini run).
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
