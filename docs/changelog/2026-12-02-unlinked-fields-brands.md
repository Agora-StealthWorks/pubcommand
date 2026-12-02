---
title: "Unlinked promo fields: brand names and old publisher names now link by themselves"
date: 2026-12-02
summary: "Brand names (like Money and Markets) and old publisher names in Unlinked promo fields now link to the right publisher by themselves. A new Re-check all button checks every waiting row again."
apps: [console, promo-studio, ispy]
---

- **Publisher text resolution** (`features/promo-model/registry-core.ts#resolvePublisher`): after no publisher name,
  alias or linked organization name matches, a live brand's name or alias (`ispy_brands`) resolves to that brand's
  publisher, and then an old name of a removed publisher or brand that was merged or folded into another resolves to
  the live publisher it ended up in. Exact matches only (`normalizeName`); brands of different publishers sharing a name
  are ambiguous unless the organization or a domain tells them apart. Brands and old names of a publisher hidden from
  other organizations are hidden with it (`registryForOrg`).
- **Registry index** (`registry-links.ts#readRegistryIndex`) now carries `brands` and `retired`. Merge pointers come from
  the platform audit (`ispy.publisher.merged`, `ispy.publisher.made_brand`, `ispy.brand.merged`; the removed record is
  the target, the keeper in `into` / `intoId`); `retiredNamesOf` follows chains and never guesses a successor.
- **Re-check** (`registry-links.ts#recheckOpenReviews`): every open `registry_link_reviews` row is resolved again; a
  match fills that empty link (never a staff-set promo, never over another link), closes the row as `linked`, refreshes
  the type and re-teaches the promo's Brain notes. Audited per promo on its organization (`promo.registry_linked`,
  `from: recheck`) and per run on the platform (`promo_model.reviews_rechecked`).
- It runs at the end of the nightly `promo-model.link-registry`, from the new manual job
  **`promo-model.reresolve-reviews`** (dry run supported), from **Re-check all** on Console → Publications → Unlinked
  promo fields (`promo_model.reviews_recheck_run`), and after a publisher or brand is added, renamed, aliased, merged or
  made a brand of another (only rows naming it; after the response, never failing the save).
- The same matching applies wherever typed publisher text is resolved, including Reporting product mapping (`reporting-products.ts` `mapProduct`): a sales affiliate name equal to a brand name maps to that brand's publisher.
- Brands of a publisher folded with "Make it a brand of…" keep their names as aliases of the brand they became; brands folded before this follow their folded publisher to its successor.
- QA follow-ups: a row staff dismissed while a re-check runs is never linked; a failed re-check never fails the nightly link job; saves re-check aliases too; Re-check all writes one platform audit per click.
