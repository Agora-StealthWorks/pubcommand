# 2026-11-30 / 12-01: Promo Model v1, the universal promo record, no duplicates

## Shipped (all merged to main and deployed)
- [Agora-StealthWorks/pubcommand#79](https://github.com/Agora-StealthWorks/pubcommand/pull/79): BrainChat promo tools can read the console workspace (OxfordHub promos).
- [Agora-StealthWorks/pubcommand#80](https://github.com/Agora-StealthWorks/pubcommand/pull/80): Promo Model foundation: tables (pulls, readings, predictions, versions, codes, copy lab), the same-list pull job, blind readers + firewall, scoring core (`tools/promo-model` reproduces the testbed: final +0.618).
- [Agora-StealthWorks/pubcommand#81](https://github.com/Agora-StealthWorks/pubcommand/pull/81): promo record page (breakdown, copy factors, versions, Add new draft), blind frozen predictions, review without CUB/scorecard/calibration, Brain notes + tracking, record backfill.
- [Agora-StealthWorks/pubcommand#82](https://github.com/Agora-StealthWorks/pubcommand/pull/82): Copy lab; pull job SQL fix.
- [Agora-StealthWorks/pubcommand#83](https://github.com/Agora-StealthWorks/pubcommand/pull/83): agent tools `promo_model_score` / `promo_model_get`; mail-month fallback for the pull.
- [Agora-StealthWorks/pubcommand#84](https://github.com/Agora-StealthWorks/pubcommand/pull/84): mail-month fallback for scoring; head-to-head label.
- [Agora-StealthWorks/pubcommand#85](https://github.com/Agora-StealthWorks/pubcommand/pull/85): platform-wide record (ownership, market library), no duplicates (`promo_dedupe`), Jev for near-duplicates and missing bucket.
- [Agora-StealthWorks/pubcommand#86](https://github.com/Agora-StealthWorks/pubcommand/pull/86): Promo Directory page; reader-model test results.

## Production runs (1 Dec 2026)
- `promo-model.pull`: 885 pulls; Spearman 0.998 vs the testbed's pull ranks on 483 shared codes.
- `promo-model.backfill`: 192 versions, 64 codes, 474 training readings, model v1 registered.
- `promo-model.brain`: 32 Promo model notes in the Master Brain.
- End-to-end scoring: PSU Wow predicted low (7th pct), actual pull rank 0.08; Project AI Clone (BIL LAUNCH - 1) predicted high (82nd pct back-end, copy only), result due late December.
- `promo_dedupe` applied after a manual backup (8aa79e5a, 01:14 UTC): 77 copies folded, 6 merged, 47 moved to The Oxford Group, 2 same-org duplicates folded, 55 marked external, 10 flagged, 7 unknown publishers left. Oxford Group now 123 live promos; console 62; 0 live copies; second dry run finds nothing.

## Reader tests (OpenRouter, about $69)
Gemini and Jev do not beat Claude in the full model (all within 0.02 of +0.62). v1 on the production API reader's answers scores +0.630, so no recalibration; v1.1 kept as an unused artifact.

## Open
- Review the 10 flagged duplicate pairs (console Promo model → Duplicates, in progress) and the 7 console promos with no publisher.
- Reporting's Mail date is empty on all sales rows; re-import the history with the Monthly mail date column (testbed mail months are the fallback until then).
- Postgres has no automatic backup schedule; Stephen may want one.
- Import the Oxford Club catalog (387) and the 158 model promos' copy as promo records; 750 pulled promos still lack copy.
- Jev: the planned "Jev in the Promo Analyzer" (second scorer of the old 8 dimensions) was never built and is replaced; Jev's role is documented in docs/PROMO-MODEL.md (decisions: duplicates, bucket, BrainChat routing).
- Brain notes for moved promos (2) to re-teach.

## Lesson
- `Prisma.sql` fragments inside `$queryRaw` work in tests but arrive as a JSON parameter in the production bundle. Write SQL inline (rule added to AGENTS.md).
- CI's Postgres orders text differently from local: compare as sets in tests (rule added).
- `query_records` caps pages at 100 rows and hides key columns like `codeKey`; page with offset and normalize codes yourself.
