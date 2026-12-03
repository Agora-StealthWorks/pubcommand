---
title: "Pub type replaces Tier in Publication Setup"
date: 2026-12-03
summary: "Publication Setup's Edit page now has a Pub type field (Front-end, Back-end, Pro, Free…) where Tier used to be. It is the same type the console's Publications list, the Wiki, Reporting and the Promo Model use, so you set it once and every app agrees."
apps: [pubsetup, wiki, websites]
---

- **One record.** A publication's type has one owner: its Publications registry record (`ispy_publications.funnel`,
  a key from Console → Admin Settings → Publication types). Publication Setup no longer keeps its own Tier.
- **Edit page.** The Tier select is gone; **Pub type** sits next to Category and lists the publication types. Saving
  writes the type to the registry record (`features/publication-types/setup-type.ts`): only for the organization's own
  publisher (read-only otherwise, "Not in Publications yet" when there is none). Audited `ispy.publication.updated`
  (`via: publication_setup`) on the platform and `pubsetup.publication.type_changed` on the organization; linked
  promos take the new type (front-end / back-end, graded or not) in the same transaction. A new publication's type is
  set once its registry record is made.
- **Readers.** `features/pubsetup/read.ts` returns `publicationType` (key) and `typeLabel` on every publication. The
  Publication Setup list and page, the Wiki list and page, websites' free / paid (`isFreePublication`), Brain notes
  and the AI tools (`list_publications` / `get_publication` `pub_type`; `create_publication` / `update_publication`
  take `pub_type`) show the Pub type instead of Tier. Sections (`modules/pubsetup/groups.ts`): the registry type
  decides first (Free → Free newsletters, Front-end / Back-end, other types their own section); the old Tier only
  places a publication with no registry type.
- **Sync.** The registry type is no longer copied into Tier (new records made from Publications get no Tier). The
  nightly `ispy.sync-publication-setup` fills an empty registry type once from the record's old Tier when it names a
  type (Free, Front-end, Back-end; "Free / lead gen" = Free), then clears the Tier (choosing a type in Publication Setup
  clears it too), and reports `typesFilled`. Imports no longer read `tier`. A type change (Setup or console) re-teaches
  the record's Brain note and refreshes the brand's websites; a type that could not be set on a new publication is
  audited `pubsetup.publication.type_not_set`.
- The `calendar_publications.tier` column stays (no migration) as that fallback.
