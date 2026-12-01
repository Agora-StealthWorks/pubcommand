---
title: Publications, promos and the wiki use the one record
date: 2026-12-01
summary: A publication's wiki page now lists the promos linked to it, even ones with no product typed. Changing a publication's code also moves its Calendar list mappings and pipeline promos. Promo pages show the publisher's real name from Publications, and adding a publisher, brand or guru in Manage now stops if it already exists.
apps: [wiki, pubsetup, promo-studio, editorial, publications, console]
---

- **Wiki promos by id** (`features/wiki/data.ts#publicationPromos`): a publication's promos are those whose
  `promos.publication_ref_id` is the live registry publication with `linked_calendar_publication_id` = the Publication
  Setup record, plus promos with `publication_ref_id IS NULL` whose legacy `product` text matches
  (`matchPublication`). A promo linked to another publication no longer shows because of stale text. The registry ids
  are read under `app.bypass_rls`; the promos through the tenant client.
- **Pub-code renames** (`features/ispy/setup-sync.ts#repointPubCode`): a code change moves `calendar_issues.publication_code`,
  `calendar_list_mappings.pub_code` and `calendar_promos.product` within the brand, in the same transaction as the
  code change, from both a Publication Setup save (`savePublicationRecord`, now one `withOrgContext` transaction;
  the audit `pubsetup.publication.updated` records the counts) and the registry sync (`syncPair`; the
  `pubsetup.publication.registry_synced` audit records the counts).
- **Registry names on promo pages** (`features/promo-model/registry-links.ts#displayNamesOf`,
  `loadPromoDisplayNames`): the Promo Analyzer's Bulk re-analyze list, a market promo's page (publisher and gurus, as
  the viewer's organization sees the registry) and Console → Promo model → Duplicates show the linked record's name;
  the old text only when the promo has no link. `listMarketPromos` (no callers; the Market list is the collection
  read) is removed.
- **Manage duplicate check** (`features/publications/quick-add.ts#duplicateError`): creating a publisher or group
  (Publications and Manage publishers), a brand or a guru runs Quick add's name/alias check and redirects back with
  an error naming the existing record. Edits are unchanged.
- **`ispy_gurus.secondary_publisher_ids`** is no longer read (registry index, directories, guru profile, editor
  linking, unlinked promo fields) or written (guru merges, the legacy import). The column stays.
