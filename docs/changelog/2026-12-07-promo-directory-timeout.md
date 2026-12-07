---
title: The Promo Directory opens again on busy days
date: 2026-12-07
summary: The Promo Directory sometimes showed "Something went wrong". It now loads quickly, even with thousands of promos.
apps: [promo-studio]
---

The Promo Directory's collection read (`features/promo-model/collection.ts#readCollection`) called the SQL function
`promo_default_visibility()` once per promo. With thousands of promos the read ran past Prisma's 5-second
transaction limit ("Transaction already closed", P2028) and the page failed. The same rules are now computed in the
query over joins to `ispy_publications` / `ispy_publishers` (one pass), the read gets a 20-second limit
(`platformTx(fn, { timeout })`), and `collection.test.ts` checks the inline rules match the function on every case.
