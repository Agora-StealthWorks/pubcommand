---
title: Track Record sync finishes for large records
date: 2026-12-07
summary: The hourly Track Record sync sometimes stopped partway on publications with many trades. It now finishes, and a publication's trades are still swapped all at once, so pages never show a half-updated record.
apps: [performance]
---

`performance.record-sync` failed in production on 2026-12-07 05:45 UTC with Prisma P2028 ("Transaction already
closed… timeout was 5000 ms, however 7013 ms passed") on `trackRecordTrade.createMany()`. The delete-and-insert swap
of a publication's trades ran in `withOrgContext` with Prisma's default 5-second interactive-transaction limit.
The swap now lives in `features/trackrecord/record/sync.ts#replaceTrades`: inserts go in batches of 500 and the
transaction gets 2 minutes (`timeout: 120_000`, `maxWait: 10_000`). It stays one transaction, so a failure rolls
back to the previous trades. `sync.test.ts` replaces a 2,507-row record and checks a failure in a later batch
leaves the stored record untouched.
