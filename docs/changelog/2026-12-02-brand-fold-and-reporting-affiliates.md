---
title: "Folding a brand into another updates Reporting, promos and the Brain"
date: 2026-12-02
summary: "When you move a brand's publications to another brand, the old brand can now be removed in the same step, and its name becomes another name of the new brand. Reporting's Affiliate, promos and the Brain then show the new brand, even where sales sheets still use the old name."
apps: [console, ispy, reporting]
---

- **Fold** (`features/publications/move-brand.ts` `foldEmptyBrand`): a brand with no live publications is soft-deleted,
  its name and aliases become aliases of the brand picked, removed publications that still point at it follow, the
  registry cache is cleared, unlinked promo fields that name it are rechecked (`recheckReviewsNamed`, via
  `brand_fold`), and the Brain notes of both brands are rewritten (the removed brand's note is withdrawn). Audited
  `ispy.brand.merged` `{ into, aliasesAdded, via: "fold" }`, the same action Merge writes, so the registry index's
  retired names (`readBrandsAndRetired`) point the old name at the kept brand. Refused for a brand linked to a
  PubCommand brand, a brand that still has publications, or another feed.
- **Move** box: new **Then remove … and keep its name** tick (on by default). When every publication moved, the brand is
  folded and you land on the new brand's page. An empty brand's page shows **Fold into another brand**.
- **Reporting → Sales, Affiliate** (`features/reporting/queries.ts` `SALES`): every Sales query now reads
  `sales_records` through a subquery whose `affiliate` is the registry name the sheet's text resolves to: the text
  without "AF: " (case and outer spaces ignored) matched to a live publisher's name or alias, else a live brand's,
  shown as that record's name with the prefix kept; unmatched text as written. Resolved by name only, never by the
  product's pub code (the affiliate is the seller). Grouping, the Affiliate filter, its dropdown and the reporting AI
  tool all follow. The stored rows are not rewritten.
