---
title: "Promos from VidRipper and iSpy now show as analyzed in Reporting"
date: 2026-12-02
summary: "Promos sent to Promo Analyzer from VidRipper, Intel emails or iSpy now get the green ◆ next to their creative code in Reporting, the same as uploaded promos. Changing a promo's creative code, on VidRipper or on the promo's Details, moves the ◆ to the new code, and every extra code typed in Details gets one too."
apps: [reporting, vidripper, intel, ispy, promo-studio]
---

- **The bug.** Reporting's ◆ "in Promo Analyzer" mark reads the promo's code records (`promo_codes`). Uploaded promos
  wrote one (`setCreativeCode`), but promos created by a VidRipper/Intel video capture, an Intel email hand-off, an iSpy
  hand-off or the OxfordHub import only set the free-text `promos.promo_code`, so Reporting never linked them (for
  example `IMCBLACK26 - 1`). Only the manual promo-model backfill turned that text into records.
- **The fix.** `syncCodesFromPromoCode` (`apps/web/src/features/promo-model/codes.ts`) runs on those paths and when a
  capture's code is edited (`updateVideoPromo`): the first code becomes the one creative row, the others alias rows
  (source `promo_code`); aliases it added before and no longer listed are removed; codes from other sources stay.
  The promo's **Details** form now syncs every code in its Promo code box the same way (before, only the first was
  saved as a record). A save that races another ignores the duplicate row. `splitPromoCodes` moved to `codes.ts` (still exported from `backfill.ts`).
- **Older promos.** Promos captured before this change get their records from Console → Promo model → **Fill promo
  record** (idempotent).
