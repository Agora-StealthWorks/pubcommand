# 2026-12-07: Reporting placeholders fold into the real promo

## Shipped
- https://github.com/Agora-StealthWorks/pubcommand/pull/208: `promo-model/code-placeholders.ts`. A results-records placeholder (code only, no copy) folds into the one real promo with the same creative code. It runs after codes are saved and nightly (`promo-model.fold-placeholders`). Cross-organization pairs, and console placeholders from another publication, are flagged instead.
- Run in production once (Usage → Jobs → Run now): "SEI ELON AUG - 1" (console placeholder) folded into SEIELONAUG-1 (Paradigm, from VidRipper).

## Why the duplicate happened
The manual results-records job had made a placeholder for the code from Reporting sales (no organization found, so it went to the console workspace). The VidRipper capture arrived later with the same code (spaces and punctuation ignored). Nothing replaced the placeholder, because results-records only skips codes that already have a promo.

## Open
- A merged promo's old `/promo-studio/shared/<id>` link returns 404 and does not redirect to the winner. This was true before this change.

## Lesson
- `draft-filter.test.ts` fails CI for any new `promo.find*` without `NOT_DRAFT_PROMO` or a `// draft-promos:` comment. Add it when writing the query.
