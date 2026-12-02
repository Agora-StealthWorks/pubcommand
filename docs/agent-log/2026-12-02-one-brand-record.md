# 2026-12-02: Three Founders → Paradigm Press, and one brand record

**Asked:** move the Three Founders brand into Paradigm Press (Three Founders empty), make that easy, make it show
everywhere (Reporting, Brain), then "merge into one record".

**Shipped (all merged to main and deployed):**
- #139 Move publications to another brand (brand page box).
- #147 Fold an emptied brand into another; Reporting's Affiliate reads publisher/brand names and aliases.
- #148 The move takes a publication's Publication Setup record (issues, send stats, promos, testimonials, Track Record).
- #149 …and its editors and brand-Brain notes (Master Brain copies refiled).
- #151 One brand record: a brand of an organization shares one id across `ispy_brands` and `brands`
  (migration `20261202230000_one_brand_record`), unique link, every create/rename/fold/delete hits both, folding a
  linked brand folds its organization brand (rolled back if it still has its own data), nightly drift check.

**Open:**
- Stephen still has to run the move on Three Founders (console → Publications → Brands → Three Founders → Move
  publications → Paradigm Press, "Then remove…" ticked). Not verified on production data: this session could not read
  production (DB reads and the Railway token were refused; the pubcommand-admin MCP needed sign-in).
- A recent Postgres backup could not be confirmed from the CLI; check Railway → Postgres → Backups.
- Organizations with no publisher still get no registry brand on brand create (`onOrgBrandCreated` uses `create:false`).

**Lessons:**
- A free-text column shown to people (Reporting's sheet affiliate) bypasses universal records until a read resolves it.
- Two tables for one real thing drift whenever any writer skips the sync: give them one id and a unique link.
- Returning `{ ok: false }` from an `ispyDb` callback commits; throw to roll back.
- Re-iding a row needs an advisory lock: two concurrent saves otherwise race on the same row.
- `pnpm` is not on PATH on Stephen's Mac: use `npx -y pnpm@10.33.4`.
