---
title: Captured promos show in your Promo Directory and wiki
date: 2026-12-07
summary: Promos the PubCommand team captures for one of your publications (for example a VidRipper capture made in the admin console) now show in your Promo Directory and on the publication's wiki page. Captured promos shared with everyone are in the normal Promos list too, and each promo's Brand line shows the brand of its publication.
apps: [promo-studio, wiki, vidripper]
---

A VidRipper capture made in the admin console is a promo of the console workspace (`ownership` external). Before
this change an organization's Promo Directory left out every external promo (only the **Market** tab showed them) and
any other organization's promo that was "Organization only", so Paradigm Press did not see a console capture of its
own BIL publication (BILLAUNCH-1), and the wiki read only the brand's own promos.

- `features/promo-model/collection.ts#readCollection` (sharedFor): a staff capture (`ownership` external) whose
  publication (else publisher) is linked to the viewing organization is listed for it whatever its visibility, except "Platform admins only"
  (`linkedToViewer`), also with platform sharing off; external promos shared with all are listed too.
- The directory marks a linked promo "shared" (opens `/promo-studio/shared/<id>` with its copy) and an unlinked
  external one "market" (opens `/promo-studio/market/<id>`). `loadSharedPromo` allows linked promos and still refuses
  plain market promos.
- The row's **Brand:** line is the publication's registry brand (`ispy_publications.brand_id`, now in
  `RegistryPublication.brandId`), else the owning brand, never the console workspace's placeholder brand.
- Wiki (`features/wiki/data.ts#publicationPromos`): the brand's own linked promos, plus staff captures of a registry
  publication linked to the organization, read across organizations (never "Platform admins only"); captures link to
  the shared page. Another organization's own promos and other brands' promos are left out.

Tests: `collection.test.ts` (linked promo listed, opened with copy, branded; platform-only hidden; third organization
does not see it), `directory.test.ts`, `wiki/data.test.ts`.
