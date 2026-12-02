# 2026-12-02: Captured promos show as analyzed in Reporting

**Asked:** why IMCBLACK26 - 1 was not marked analyzed (◆) in console Reporting.

**Cause:** Reporting's ◆ reads `promo_codes`. VidRipper/Intel video captures, Intel email hand-offs, iSpy hand-offs and
the OxfordHub import only set the free-text `promos.promo_code`; only the manual promo-model backfill turned that into
records. The Details form also saved only the first code.

**Shipped:** PR https://github.com/Agora-StealthWorks/pubcommand/pull/150. `syncCodesFromPromoCode`
(`features/promo-model/codes.ts`) on every hand-off path, `updateVideoPromo` and the Details form; tests in
`codes.test.ts` and `handoff-links.test.ts`.

**Open:** run Console → Promo model → **Fill promo record** once after deploy so promos captured before this fix
(including IMCBLACK26-1) get their code records. Not confirmed against production data: Postgres has no public URL,
the pubcommand-admin MCP needed authorizing, and `railway ssh` needs a registered SSH key.

**Lesson:** a field that other features match on (`promos.promo_code`) must be written through the one helper that
also writes its canonical records; any new path that sets `promoCode` must call `syncCodesFromPromoCode`.
`pnpm` was not on PATH in this desktop shell; `npx -y pnpm@10.33.4` works.
