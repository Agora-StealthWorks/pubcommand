---
title: Review possible duplicate promos in the console
date: 2026-12-01
summary: Staff can now compare promos that look alike side by side on the Promo model page's new Duplicates tab, and choose to merge them, keep one as a version of the other, or mark them as different promos.
apps: [console, promo-studio]
---

- New console tab **Promo model → Duplicates** (`/promo-model/duplicates`): open `promo_duplicate_flags` rows (and a **Reviewed** filter) as side-by-side cards with title, organization, brand, publisher, creative codes, created date, word count, analyses, prediction band and the first ~300 words of the primary version (platform read), plus the rule and the score (Jev probability or shingle Jaccard). Viewing needs Reporting access; deciding needs `platform.brain.manage`.
- Decisions (`apps/web/src/features/promo-model/duplicate-review.ts`, server action `duplicate-actions.ts`): **Merge** (new `foldPromo()` in `dedupe.ts` wraps `foldInto` in one platform transaction), **Link as version** (the loser's primary version is moved to the winner and relabelled "Version: <title>", status retired or live, or created from its source text; then folded) and **Not a duplicate**. Status `merged` / `variant` / `not_duplicate` with `reviewed_by_id`, `reviewed_at`, `reason`, claimed in the same transaction (a second click is refused).
- Audited as `promo.duplicate_resolved` on `promo_duplicate_flag` with the moved row ids, version map, renamed files and the version step, for reversal by hand.
- `planDedupe()` now skips a pair with a flag row in either order (it already skipped the stored order), so reviewed pairs are never flagged again.
