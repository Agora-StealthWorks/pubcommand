---
title: "Move all of a brand's publications to another brand in one step"
date: 2026-12-02
summary: "On a brand's page in Publications you can now move all of its publications to another brand, even one under a different publisher. The old brand is left empty."
apps: [console, ispy]
---

- New **Move publications to another brand (N)** box on console → Publications → a brand
  (`features/publications/move-brand.ts`, `moveBrandPublicationsAction` in `edit-actions.ts`).
- The picker lists every other live brand of a live publisher in the same feed, labelled with its publisher.
- Each publication is saved through `saveRegistryPublication` with the target brand and publisher (`via: "move_brand"`),
  so its lists, mail, inboxes, routing rules and promos follow it to the new publisher, its Publication Setup record stays
  linked and it is audited `ispy.publication.updated`.
- Skipped and named in the notice: a publication whose Publication Setup record is in a PubCommand brand the target is
  not linked to, and a pub code that clashes under the target publisher. Brands of different feeds are refused.
- The source brand is never removed. One platform audit on it: `ispy.brand.publications_moved` `{ into, moved, skipped }`.
- Why: Merge only joins brands of the same publisher and removes the merged one; this empties a brand into any brand.
