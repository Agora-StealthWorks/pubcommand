# Promo Model tools (offline)

Developer tooling for the **Promo Model** (v1, v1.1, v1.2), the prediction of a promo's same-list pull. It is not part of the app and nothing here runs in production. The app scores promos in TypeScript (`modules/promo-studio/model/`) from the JSON these scripts write.

**Confidential.** `testbed/` holds internal Agora sales figures and promo copy. Keep it inside the company.

## What is here

| Path | What |
| --- | --- |
| `reproduce.py` | The five-period test of a version (`--version v1`, `--version v1.2`, or both): model A (copy only), B (product average), C (the final model) and each part, per cut, with front-end and back-end means. `--seeds N` repeats it over forest seeds 0..N-1; `--json` writes every number. |
| `export_v1.py` | Fits a version on all 158 promos and writes its artifact and the TypeScript test fixtures (v1 also writes the training corpus and the traits fixture). `--version v1.2` builds v1 without the formatting traits and adds the `validation` block. With `--version v1.1 --r1 … --r2 … --opening …` it fits the same model on other reader answers (e.g. the API readings in `reader-compare/`). A version other than v1 writes only `artifacts/<version>.json` and `fixtures/score-parity-<version>.json`. |
| `export_copy_import.py` | Writes `artifacts/copy-import.json.gz` for the `promo-model.copy-import` job: plain-text copy per creative code (the 158 full copies, then the catalog and analysed notes from the knowledge vault, via `PROMO_HANDOFF` or `--vault`). Reads only the file number and key from the results key map; the bundle holds no results (`docs/PROMO-MODEL.md`, "Copy import"). |
| `common.py` | Builds every feature set exactly as the testbed did, from the files in `testbed/`. `MODEL_VERSIONS` (each version's readings and dropped traits) and `backtest()` (the five-period test) are shared by both scripts. |
| `traits.py` | `lessons()`, the 74 counted book traits, copied from the testbed. `traits.ts` is its port. |
| `testbed/` | The model testbed pack: `SUMMARY.md`, `MODEL_SPEC.md` (the spec), the rubrics, the reader answers, the copy, and the original scripts. |
| `testbed/results_only/` | **Results.** `promo_key_map.csv` (promo number → creative key, pull, pull_rank) and `study_sets/` (labelled winner and loser packs). |

## The results rule

`testbed/results_only/` and anything holding `pull` or `pull_rank` (the `*_158.csv` files, `promo_same_list_pull.csv`, the exported `training-corpus.json`) hold sales results. **They must never be read by any process that builds a reader or judge prompt.** Readers and judges get only the rubric and the promo text (`testbed/inputs/promo_copy_full/`, `testbed/inputs/promo_copy_excerpts/`).

## How to run

Python 3 with numpy, pandas, scipy and scikit-learn. Run Python with `-I`.

```
python3 -I tools/promo-model/reproduce.py                                   # v1, about 25 seconds
python3 -I tools/promo-model/reproduce.py --version v1 --version v1.2 --seeds 5   # side by side, about 4 minutes
python3 -I tools/promo-model/export_v1.py --version v1.2                     # about 2.5 minutes (runs its own five-period test)
cd tools/promo-model/testbed/model_compare && python3 -I compare_reader.py ../round2_reading_raw.jsonl --rubric 2
```

`reproduce.py` gives for v1, as `MODEL_SPEC.md` section 1 says: COPY v3 **+0.57**, COPY v3b +0.54, product average **+0.48**, final model **+0.62** (means over the five cuts). The reader-comparison baseline gives +0.39 (rubric 2) and +0.44 (rubric 1).

Running `export_v1.py` with no `--version` re-exports v1 and overwrites `v1.json`. Do not commit that: `v1.json` is what the frozen v1 predictions were made with. (Refitting v1 today gives the same model; only `createdAt`, a `readings` label and last-digit noise in the parity fixture differ.)

## Versions

| Version | Built from | Five-period test (seed 0): final, copy, product average, front-end, back-end |
| --- | --- | --- |
| v1 | stored testbed readings, 74 counted traits | +0.618, +0.539, +0.479, +0.558, +0.435 |
| v1.1 | the production API reader's answers (`reader-compare/RESULTS.md` Part 3) | final +0.610; never shipped |
| v1.2 | stored testbed readings, 58 counted traits: `FORMATTING_TRAITS` in `common.py` dropped | +0.614, +0.543, +0.479, +0.549, +0.446 |

Over forest seeds 0..4 the final means are +0.615 (v1) and +0.616 (v1.2); v1.2 minus v1 per seed is −0.004, +0.001, +0.005, +0.000, +0.002. The 16 dropped traits measure how a transcript was typed (capitals, bullets, ellipses, subheads, parentheses, exclamations, commas, paragraph and sentence length, transitions, questions), not what the promo says. See `docs/PROMO-MODEL.md`, "Versions".

To add a version: add it to `MODEL_VERSIONS`, run `reproduce.py --version v1 --version <new> --seeds 5`, then `export_v1.py --version <new>`; add the artifact to `ARTIFACTS` in `apps/web/src/features/promo-model/artifacts.ts`, its parity fixture to `score.test.ts`, and register it in `features/promo-model/versions.ts` (with an experiment record if it is adopted). Never tune weights by hand: refit with the same procedure.

The data directory defaults to `testbed/`; set `PROMO_MODEL_DATA` to use another copy.

## How the export works

- Every sub-model is refitted on all 158 promos exactly as in the backtest: ridge for the two readings (and the COPY v3 single-ridge variant), random forests (500 trees) for the opening reading and the book traits, the product average with shrinkage k = 3, and the linear `pull_rank ~ product mean + hc` for the head-to-head part.
- Each part's **reference distribution** per bucket (front-end, back-end) holds out-of-fold predictions (10-fold) for the fitted parts and leave-one-out values for the product average, so a new promo is compared with predictions made the way its own will be. Bands are the thirds of the final score.
- Fixtures for the TypeScript parity tests are written to `modules/promo-studio/model/fixtures/`. After a refit, run `pnpm --filter @pubcommand/modules exec vitest run promo-studio/model`.

## The original testbed scripts

The scripts in `testbed/` are kept as they were tested, with their `/home/claude/...` paths changed to paths under `testbed/` (`PROMO_MODEL_DATA`). Most of them first rebuild the promo list from the original OxfordHub handoff (`promo-analyzer-handoff-core.zip`) or the raw daily sales exports, which are not in this pack; set `PROMO_HANDOFF` to the unpacked handoff to run them. Files they need that are not in the pack point at `testbed/NOT_IN_PACK/`. `common.py` rebuilds the same data from the pack alone, which is what `reproduce.py` and `export_v1.py` use.
