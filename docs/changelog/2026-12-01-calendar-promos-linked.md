---
title: Calendar promos are linked to Publication Setup
date: 2026-12-01
summary: When you add or edit a promo on the Calendar, you pick its publication and editors from Publication Setup. If a publication or editor is renamed there, the promo shows the new name by itself.
apps: [editorial, pubsetup]
---

- New column `calendar_promos.calendar_publication_id` (FK to `calendar_publications`, ON DELETE SET NULL) and new table `calendar_promo_editors` (promo, `pubsetup_editors` editor, sort order; tenant row-level security). Migration `20261201270000_calendar_promos_linked`.
- The promo create and edit forms save ids. The server accepts only the brand's active Publication Setup records and editors, or the ones the promo already has. `product` is kept as a cache of the linked record's code.
- The promo page, the board, the promo pickers, the Brain note and the launch event read the code and names from the linked records. Unlinked older values show "(not linked)" and stay until someone picks the record.
- Backfill `calendar_promos_link_records()`: exact, unique matches only (pub code in the same organization and brand; editor name ignoring case). Linked editor names leave `gurus`; anything ambiguous or unmatched stays as text.
- Create and edit are audited `calendar.promo.created` / `calendar.promo.updated` with the publication and editor ids.
