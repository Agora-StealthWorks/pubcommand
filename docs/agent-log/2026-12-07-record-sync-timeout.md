# 2026-12-07: Track Record sync P2028

**Shipped:**
- [PR #196](https://github.com/Agora-StealthWorks/pubcommand/pull/196): the hourly `performance.record-sync` failed at
  05:45 UTC with P2028 (7 s in a 5 s transaction) on `trackRecordTrade.createMany`. The delete-and-insert swap moved to
  `features/trackrecord/record/sync.ts#replaceTrades`: batches of 500, `withOrgContext(..., { timeout: 120_000,
  maxWait: 10_000 })`, still one all-or-nothing transaction. `sync.test.ts` swaps a 2,507-row record and checks a
  failure in a later batch rolls back.

**Open:** nothing for this job. Other interactive transactions doing bulk writes on Prisma's default 5 s may hit the
same limit as data grows; `withOrgContext` and `platformTx` both take `{ timeout }`.

**Lesson:** Bulk replace inside `withOrgContext` / `$transaction(async tx => …)` needs an explicit `timeout`; the
5 s default is per transaction, not per statement, so batching alone does not help.
