# Promo Model tools (offline)

Developer tooling for **Promo Model v1**, the prediction of a promo's same-list pull. It is not part of the app and nothing here runs in production. The app scores promos in TypeScript (`modules/promo-studio/model/`) from the JSON these scripts write.

**Confidential.** `testbed/` holds internal Agora sales figures and promo copy. Keep it inside the company.

## What is here

| Path | What |
| --- | --- |
| `reproduce.py` | Re-runs the five-cut backtest and prints model A (copy only), B (product average) and C (the final model). |
| `export_v1.py` | Fits the production model on all 158 promos and writes the artifact, the training corpus and the TypeScript test fixtures. With `--version v1.1 --r1 … --r2 … --opening …` it fits the same model on other reader answers (e.g. the API readings in `reader-compare/`) and writes only `artifacts/<version>.json` and `fixtures/score-parity-<version>.json`. |
| `common.py` | Builds every feature set exactly as the testbed did, from the files in `testbed/`. |
| `traits.py` | `lessons()`, the 74 counted book traits, copied from the testbed. `traits.ts` is its port. |
| `testbed/` | The model testbed pack: `SUMMARY.md`, `MODEL_SPEC.md` (the spec), the rubrics, the reader answers, the copy, and the original scripts. |
| `testbed/results_only/` | **Results.** `promo_key_map.csv` (promo number → creative key, pull, pull_rank) and `study_sets/` (labelled winner and loser packs). |

## The results rule

`testbed/results_only/` and anything holding `pull` or `pull_rank` (the `*_158.csv` files, `promo_same_list_pull.csv`, the exported `training-corpus.json`) hold sales results. **They must never be read by any process that builds a reader or judge prompt.** Readers and judges get only the rubric and the promo text (`testbed/inputs/promo_copy_full/`, `testbed/inputs/promo_copy_excerpts/`).

## How to run

Python 3 with numpy, pandas, scipy and scikit-learn. Run Python with `-I`.

```
python3 -I tools/promo-model/reproduce.py          # about 20 seconds
python3 -I tools/promo-model/export_v1.py          # about 30 seconds
cd tools/promo-model/testbed/model_compare && python3 -I compare_reader.py ../round2_reading_raw.jsonl --rubric 2
```

`reproduce.py` gives, as `MODEL_SPEC.md` section 1 says: COPY v3 **+0.57**, COPY v3b +0.54, product average **+0.48**, final model **+0.62** (means over the five cuts). The reader-comparison baseline gives +0.39 (rubric 2) and +0.44 (rubric 1).

The data directory defaults to `testbed/`; set `PROMO_MODEL_DATA` to use another copy.

## How the export works

- Every sub-model is refitted on all 158 promos exactly as in the backtest: ridge for the two readings (and the COPY v3 single-ridge variant), random forests (500 trees) for the opening reading and the book traits, the product average with shrinkage k = 3, and the linear `pull_rank ~ product mean + hc` for the head-to-head part.
- Each part's **reference distribution** per bucket (front-end, back-end) holds out-of-fold predictions (10-fold) for the fitted parts and leave-one-out values for the product average, so a new promo is compared with predictions made the way its own will be. Bands are the thirds of the final score.
- Fixtures for the TypeScript parity tests are written to `modules/promo-studio/model/fixtures/`. After a refit, run `pnpm --filter @pubcommand/modules exec vitest run promo-studio/model`.

## The original testbed scripts

The scripts in `testbed/` are kept as they were tested, with their `/home/claude/...` paths changed to paths under `testbed/` (`PROMO_MODEL_DATA`). Most of them first rebuild the promo list from the original OxfordHub handoff (`promo-analyzer-handoff-core.zip`) or the raw daily sales exports, which are not in this pack; set `PROMO_HANDOFF` to the unpacked handoff to run them. Files they need that are not in the pack point at `testbed/NOT_IN_PACK/`. `common.py` rebuilds the same data from the pack alone, which is what `reproduce.py` and `export_v1.py` use.
