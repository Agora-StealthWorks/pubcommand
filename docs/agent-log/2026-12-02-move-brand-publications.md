# 2026-12-02: Move a brand's publications to another brand

**Asked:** move the Three Founders brand into the Paradigm Press brand (Three Founders left empty), and make that easy.

**Shipped:** console → Publications → a brand → **Move publications to another brand (N)** (`features/publications/move-brand.ts`).
Each publication goes through `saveRegistryPublication`; record-linked ones move only to the brand linked to their
Publication Setup record; pub-code clashes and failures are skipped and named; the source brand stays, empty.

**Open:** the actual Three Founders → Paradigm Press move still has to be done in the console after deploy (no
production access from this session: the pubcommand-admin MCP needed sign-in and direct DB reads were refused).
If Three Founders' publications have Publication Setup records in a different PubCommand brand than Paradigm Press,
they will be listed as not moved: moving a Setup record between PubCommand brands is not supported yet.

**Lesson:** `pnpm` was not on PATH on this Mac; `npx -y pnpm@10.33.4 …` works.

## Follow-up: fold + Reporting from the universal record

Stephen moved Three Founders' publications, but Reporting still showed "Three Founders": Reporting's Affiliate was the
sales sheet's raw text. Now Reporting resolves the text against publisher and brand names/aliases, and the move box
folds the emptied brand into the new one (its name becomes an alias; audited `ispy.brand.merged`, which the promo
registry index already treats as a retired name). Three Founders, already empty, needs **Fold into another brand** on
its page once this deploys.

**Lesson:** a sheet's free-text column (Reporting's affiliate) bypasses universal records until a read resolves it;
look for raw text columns shown to people whenever a registry rename/move/fold "doesn't show".
