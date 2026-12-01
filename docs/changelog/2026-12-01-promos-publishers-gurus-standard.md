---
title: Publishers & gurus now shows the official list
date: 2026-12-01
summary: The Publishers & gurus tab in Promos now shows the official publishers and gurus from Publications, with how many of your promos each one has. Names can no longer be renamed or merged there; ask your platform admin to change a name in Publications and it changes everywhere.
apps: [promo-studio]
---

Stephen's decision: "publishers and gurus under promos should be removed and replaced with the standard records"
(AGENTS.md "One record per real thing").

- **Removed:** the per-brand page at `/promo-studio/directory` that renamed, merged, aliased or hid free-text publisher,
  guru and product names (`modules/promo-studio/entities.ts`, the `mergeEntity` / `toggleEntityHidden` /
  `removeEntityOverride` actions, `loadOverrides`). The old URL (org and console) redirects to the new page.
- **New:** `/promo-studio/publishers` (tool tab **Publishers & gurus**, console mirror too), read-only. It lists the
  Publications registry's publishers and gurus the organization may see (`orgRegistry`; contributor-only gurus left
  out; groups only with promos), each with its promo count in the organization by registry id (`publisher_ref_id`,
  `promo_gurus`; deleted, merged and "Platform admins only" promos excluded; brand-limited members count their brand)
  and a link to the Promo Directory filtered by `pid` / `guru`. Data: `apps/web/src/features/promos/standard-records.ts`.
- **Renames no longer apply anywhere:** the Promo Directory (`directory.ts`, `collection.ts` lost `legacyName`), the
  agents' `brandDirectoryRows`, the best-performers gallery (`bestPerformers` now reads the registry publisher by id,
  `publisherNameOf`) and the promo page (`promoInsights` no longer returns overrides). A promo's own text shows only
  when it has no registry link.
- **Data:** `promo_entity_overrides` is kept (no destructive migration) but nothing reads or writes it.
- Tests: `apps/web/src/features/promos/standard-records.test.ts` (pure counts and view; database: org visibility,
  contributors, brand limits, the console, directory names and id filters, the gallery, old renames ignored).
