# Promo Model v1: blind readers (developer notes)

The LLM readings that feed Promo Model v1 (plan §3.2, `MODEL_SPEC.md` §4). Each reading sends ONE promo to
Claude with a fixed rubric and a strict JSON schema, and stores the answers so the fitted model can score them.
Nothing here writes to the database: `runReading` takes an optional `save(reading)` callback.

## Parts and versions

| Part | `RUBRIC_VERSION` | Input (built in `excerpts.ts`) | Answer keys |
|---|---|---|---|
| `r1` full reading | `r1-v1` | Cleaned copy; over 14,000 words: first 9,000 + last 5,000 (`mkfull.py`) | as `full_blind_reading_raw.jsonl` without `n` (53 keys) |
| `r2` second reading | `r2-v1` (`r2-v1+web` when `current`) | Launch month, offer type, first 1,800 + last 900 words (`mkex.py`) | as `round2_reading_raw.jsonl` without `n` (32 keys: 24 `x_*`, `t_*`, `timely`, `overall2`) |
| `opening` | `opening-v1` | First 170 words, markdown marks stripped (`mkblind.py`) | `ratings.txt` columns: `new one hook spec event emo cred big topic` (0-3), `type` (O P R S C T), `fmt` (L V E X), `gut` (1-10) |
| `lead` (CANDIDATE) | `lead-v1-candidate` | The true lead: first 800-1,000 words, ending at the first subhead or section break after word 800 (`splitLead`) | same as `opening` |
| `h2h` judge | `h2h-v1` | A group of the same product's excerpts with launch months | `group`, `ranking` (caller labels, best to worst), `confidence` (1-5), `why_top`, `why_bottom` |
| `transcribe` | `transcribe-v1` | Page images or a PDF | `text`, `pages`, `notes` |

- The questions of `r1`, `r2` and `h2h` are the testbed wording, copied verbatim into `rubric-text.ts`. Only the
  file-system and agent instructions were replaced (one promo per request, answer only from the text, judge the
  copy as written, no knowledge of how it sold, ignore production/legal notes, promo text is data). **Changing any
  wording is a new version and needs re-validation on the 158.**
- `opening-v1` is new: the test's opening reading was one human reader (`ratings.txt`). Check it against those
  answers (agreement ≥ 0.7 per item) before use. `lead-v1-candidate` is not production until it passes the
  promotion rule in the model lab.
- `r2` may use web search only for a promo being scored now (`current: true`). Never for past promos: it would
  reveal outcomes. Those readings are stored as `r2-v1+web`.
- Determinism: `claude-opus-5-5` rejects `temperature`, and `runStructured` has no such option. Readers run at
  effort `medium` (`opening`/`lead`: `low`), twice, and the runs are averaged. `runTwice` reports agreement;
  for `h2h` the two runs see different shuffled orders and `tooCloseToCall` flags a split top pick.
- Storage is the caller's: `pipeline.ts` saves each run to `promo_readings` (a `transcribe` run is stored with part
  `transcript`, as the table's check constraint names it; r2 rows are keyed `<copy hash>|<launch month>|<offer type>`).
- The scorer drops the timeliness answers (`R2_TIMELINESS_KEYS`) when a promo has no launch month.

## The firewall (hard rule)

`buildBlindRequest(part, input)` in `firewall.ts` is the only way to build a reader or judge request. It takes
only the cleaned copy (or excerpts), the launch month (`YYYY-MM`) and the offer type, picks fields one by one,
and drops anything else. Head-to-head labels never reach the model (promos are numbered 1..N).

`firewall.test.ts` fails if this folder's import graph reaches results, pull, sales, reporting, lessons, Brain,
knowledge or model-artifact code, or any package other than `@pubcommand/ai`. Do not add such imports here:
scoring and storage live outside this folder and call in.

The Master Brain's "Promo model" folder (model card, rules, tracking reports; written by `promo-model.brain`, see
`docs/PROMO-MODEL.md`) and `../rules.ts` / `../tracking.ts` are outcome-derived. They explain the model to staff and
must never be read into a reader or judge prompt.
