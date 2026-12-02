---
title: "Moving a brand's publications now takes their Publication Setup records along"
date: 2026-12-02
summary: "When you move a brand's publications to another brand, a publication that has a Publication Setup record now moves with its record, issues and send stats, so nothing is left behind and the old brand can be removed."
apps: [console, pubsetup]
---

- `features/publications/setup-record-move.ts` `moveSetupRecordToBrand`: moves a `calendar_publications` row to another
  PubCommand brand of the same organization (slug suffixed on a clash, category matched by name else none, a pub code
  the target already has refused) with `calendar_issues` and `calendar_list_mappings` (brand + code; a label the target
  already maps stays), `calendar_promos`, `testimonials`, `testimonial_capture_links` and `track_record_services`
  (by record id). Audited `pubsetup.publication.brand_moved` on the organization.
- `moveBrandPublications`: a publication whose record is in another PubCommand brand moves with its record instead of
  being skipped. An unlinked target brand is first linked to the record's organization's brand of the same name or
  alias when exactly one unlinked match exists. Other organizations are still skipped and named.
