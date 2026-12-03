# 2026-12-03: Reporting → Mailings (Agora send results, linked to Publications and iSpy)

## Shipped

- PR https://github.com/Agora-StealthWorks/pubcommand/pull/162.
- Agora's mailing sheet (one row per send × offer code) is read every morning at 6:15 AM ET (job
  `reporting.mailings`) into `mailing_sends` + `mailing_offers`. Each mail date on the sheet replaces that date's sends
  (send ids are kept, so iSpy matches survive). Checked locally against the real sheet: 1,691 rows became 1,154 sends,
  and the saved totals match the sheet exactly.
- Sends link to the registry by id: the sender and offer owner to publishers; the e-list code to a list (by
  editorial/dedicated pub code, then name/synonym) or to a publication (by pub code, or the code minus DED).
  Unmatched lists are listed on Sources → Mailings. Registry merges now move mailing links (`features/ispy/merge.ts`).
- Reporting → Mailings tab (console + org; an org is locked to its own market), send page, and a "Send results (Agora)"
  card on iSpy emails (Reporting users only), with Right send / Wrong send and Put back.

## Open

- **First production read.** The sheet is seeded in `report_sources` (id `mailings`). Press Read now on Sources →
  Mailings, then work the "Lists not in the registry" list: many eight-letter list codes (WEALTHRE, LIBWEALT…) need a
  list synonym in Publications, then Link lists again. Production could not be queried from this Mac.
- **Unlinked senders count as Financial** (same rule as Sales). A new Health affiliate that is not yet in Publications
  would show in Financial organizations' Mailings until it is added.
- **Brain teaching (needs Stephen's OK):** a weekly `mailings.teach` job writing keyed notes `mailings:list:<id>`,
  `mailings:publication:<id>` and `mailings:benchmarks` through a shared keyed-note helper (pattern of
  `upsertPromoModelNote`), plus BrainChat tools `mailings_report` / `mailing_send` mirroring `sales_report`, and
  final send results added to iSpy copy notes via `copyNote()`.
- Tests for registry merges moving mailing links are not written yet (`merge-records.test.ts`).
- The UI agent proposed a "More filters" toggle for the less-used Mailings and Sales dropdowns.

## Lessons

- The local Postgres is shared by several sessions: `main-brain/books.test.ts` failed locally for state reasons and
  passed in CI. Don't chase local failures in files the branch doesn't touch.
- Test setup runs `pnpm` through `execSync`; on this Mac pnpm is not on PATH. A shim script on PATH that runs
  `npx -y pnpm@10.33.4 "$@"` makes database tests run.
- Never run `prisma format`: it rewrites every schema file.
