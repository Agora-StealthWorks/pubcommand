---
title: Browse market promos in Promo Analyzer
date: 2026-12-01
summary: Promo Analyzer now has a Market list next to your own promos. It shows promos from other publishers that the PubCommand team collected, so you can read them like a shared swipe file. When a promo's type is missing, PubCommand now tries to tell whether it is front-end or back-end on its own.
apps: [promo-studio]
---

- The Promo Analyzer sidebar list has **Ours** / **Market** chips. **Market** (`?scope=market`) lists promos with `ownership = external`, not deleted and not merged (`merged_into_id` null), across organizations, through `listMarketPromos()` in `apps/web/src/features/promo-model/market.ts` (platform read via `platformTx`, read-only). Search and a Front-end / Back-end filter work there; the function also takes product, band and has-copy filters. Rows carry title, publisher, experts, product, creative code, bucket, type, first mail month, prediction band/percentile and the newest pull rank, never revenue, orders or price.
- A market row opens `/promo-studio/market/<id>` (organization sites and the console mirror): the promo record with `writable=false`, no draft/score/edit actions and no Review, Results or More panels, under "Market promo · captured by PubCommand staff · read-only". `loadMarketPromoView()` returns the owner's view (scoring off) and refuses internal, merged or deleted promos. Permission: `promo.read`.
- Promos merged into another are left out of every organization list and count: the sidebar list and BrainChat's `promo_search`, Directory and other brand views (`brandPromoData`, `realWorldScores`, `retier`), Lessons, the Performance link picker, best-performer examples in the packager, the wiki's promos box, and the head-to-head groups in scoring and Copy lab.
- Scoring a promo with no bucket and no telling promo type now asks Jev (`classifyBucket()` in `features/promo-model/classify.ts`) using the opening ~2,000 and closing ~800 words. A choice with confidence ≥ 0.8 is stored in `promos.bucket` and recorded in the prediction's parts as `bucketSource: "jev"` with `bucketConfidence`; otherwise the old "Set front-end or back-end" message stays.
