# 2026-12-01: Publications registry (one record per real thing)

## Shipped
- [Agora-StealthWorks/pubcommand#90](https://github.com/Agora-StealthWorks/pubcommand/pull/90): the console has a Publications group (publishers/publications, gurus, unlinked promo fields), and promos link to the registry by id (publisher, publication, gurus). Pickers and filters cascade, and the Promo Directory has a Guru filter. Front-end/back-end comes from the publication's funnel (staff → publication → promo type → Jev). The `promo-model.link-registry` job runs nightly. The AGENTS.md rule "One record per real thing" and `docs/DATA-MODEL.md` were added.
- The deploy succeeded (Railway `005a5ed3`), and the migration applied in about 3 seconds.

## First production link run
- 185 live promos:
  - 148 (80%) have a publisher;
  - 123 (66%) have a publication;
  - 166 (90%) have gurus;
  - 111 take their type from the publication.
- Open review rows (Console → Publications → Unlinked): 30 publisher, 61 publication, 10 guru.
- Registry: 149 publications, 52 with a pub code and 50 with a funnel. Most unlinked publications are missing a code or alias in the registry; adding them in Publications links promos on the next nightly run.

## Open
- Phase 2: Publication Setup (calendar_publications) identity fields should become registry references. Brain guru and publication notes should be keyed to registry ids. Duplicate registry entries need a dedupe pass.
- Stephen:
  - work the Unlinked list;
  - add pub codes and funnels to publications;
  - the earlier items in `2026-12-01-promo-model-v1.md` (10 flagged duplicate pairs, 7 console promos with no publisher, re-importing sales history with mail dates, a backup schedule).

## Lessons
- `platformTx` takes no options (unlike `ispyDb`); a `{ timeout }` argument fails typecheck.
- Registry reads for an organization must go through `orgRegistry()` (hideFromOtherOrgs). The raw index is for the console only.
- Creative-code to pub-code matching must use the longest registry code within a known publisher, never a fixed 3-character prefix.
