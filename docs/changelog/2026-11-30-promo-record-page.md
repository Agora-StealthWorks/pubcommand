---
title: A new promo page with the prediction, breakdown and drafts
date: 2026-11-30
summary: Each promo now opens on one record page. It shows the promo's headline next to its predicted pull, a plain breakdown of what the promo is, the copy factors that matter, and every draft. You can add a new draft to any promo and score it.
apps: [promo-studio]
---

- `/promo-studio/<id>` (organization and console) is replaced by the promo record (`apps/web/src/features/promo-model/ui/promo-record.tsx`): headline block + Prediction card, lifecycle strip from `promo_versions`, tabs Breakdown | Copy factors | Review | Versions & drafts | Documents | Results | Package | Copy | Details | Training | History.
- Review keeps the existing review sections (no CUB). Old `?tab=` keys map into Review sections; package, files, export and live subroutes are unchanged.
- Data contract: `features/promo-model/view-types.ts` (`PromoModelView`), loaded through `features/promo-model/ui/data.ts`. Actions: `addDraft`, `scoreNow`, `updateBreakdown`, `setPromoModelFields`.
- Pure helpers (`ui/format.ts`) are unit-tested: band/percentile wording, factor grouping and filters, heat strip, lifecycle order, when Score now shows.
