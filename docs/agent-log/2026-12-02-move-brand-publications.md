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
