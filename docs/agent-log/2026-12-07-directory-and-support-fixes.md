# 2026-12-07: Promo Directory timeout, Support Agents crash

**Shipped:**
- [PR #193](https://github.com/Agora-StealthWorks/pubcommand/pull/193): the Promo Directory failed with P2028 (transaction
  past 5 s). `readCollection` called `promo_default_visibility()` once per promo; the rules now run inline over joins,
  the read gets 20 s (`platformTx(fn, { timeout })`), and `collection.test.ts` checks inline = function.
- [PR #194](https://github.com/Agora-StealthWorks/pubcommand/pull/194): Support Knowledge → Agents (and Publication Setup →
  Integrations) used `groupBy` on `tenantDb`, which threw `Unsupported tenant operation`. The tenant client now allows
  `groupBy` and `aggregate` with the organization filter (database agent: safe).

**Open:** `performance.record-sync` also hit P2028 at 05:45 UTC (`trackRecordTrade.createMany` in an interactive
transaction). Not looked at.

**Lessons:**
- A "Something went wrong" reference is the Next.js `digest`: `railway logs --service pubcommand | grep <digest>`
  finds the stack.
- The tenant client allows only the operations in `READ_WRITE` (`packages/db/src/tenant.ts`); anything else fails only
  at runtime. Typecheck and tests on other tables do not catch it.
- Reading production Postgres directly from this Mac is blocked by the permission classifier; diagnose from logs and
  code, or ask Stephen.
