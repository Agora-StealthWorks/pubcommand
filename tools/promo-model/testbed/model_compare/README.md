# Comparing other reader models (Jev, Gemini, etc.) with Claude

1. Produce answers from the other model: `run_reader_openrouter.py` (OpenRouter, `--rubric 1|2|opening`, tested 2026-11-30/12-01 with `google/gemini-4-carbon` and `anthropic/claude-opus-5.5`; prompts from `reader-compare/export_prompts.ts`) or `run_reader_jev.py` (TypeSafe Jev). Same rubric text, same promo text, no results. Results: `tools/promo-model/reader-compare/RESULTS.md`; full-model re-fit with other readers' answers: `reader-compare/refit.py`.
2. Compare: `python3 compare_reader.py answers.jsonl --rubric 2` (tested offline). It reports agreement with Claude per question and the five-cut backtest for Claude alone, the other model alone, and both averaged.
3. Run each model twice and compare the two runs with the same script (pass run 2 as the answers and `--base` run 1). Repeat-run agreement is the best guide to which reader to trust.

Watch for hindsight: a model whose knowledge extends past a promo's mail date knows what happened next. Rubric 2's timeliness questions tell the reader to ignore later events; check newer models obey that.
Jev: 60,000-character input limit, no web search. Use it for rubric 2 and the lead reading only.
