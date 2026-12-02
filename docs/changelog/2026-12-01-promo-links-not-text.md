---
title: Promos link to Publications instead of typed names
date: 2026-12-01
summary: A promo's publisher, publication and gurus now always come from the Publications list. The typed Publisher, Guru(s) and Product boxes are gone from the upload form and the Details tab, and promos sent from Intel, VidRipper and iSpy arrive already linked.
apps: [promo-studio, intel, vidripper]
---

Enforces AGENTS.md "One record per real thing" for promos: `promos.publisher_ref_id`, `publication_ref_id` and
`promo_gurus` are the only identity; the legacy text columns `promos.publisher`, `product` and `gurus` are no longer
written by these paths (readers still fall back to them for old promos when a link is empty).

- **Upload form and Details tab** (`features/promos/details-fields.tsx`, `actions.ts`): the Publisher, Guru(s) and
  Product inputs and their Publication Setup suggestions are removed; `details()` no longer reads them, so `createPromo`
  and `updatePromoDetails` never write the text. The upload form still requires a registry publisher and a guru
  (`checkNewPromoLinks`). More → Details links to the Breakdown tab's registry pickers.
- **Analysis** (`features/promos/server.ts`): the detected publisher, product and gurus (`detectedFrom`) are no longer
  written to the promo; they are passed to `afterReview` and reach `linkPromoRegistry` as hints first
  (`pipeline.ts#reviewLinkHints`; `ReviewHints` now takes several publisher and product texts in order).
- **Hand-offs** (`intel/server.ts`, `intel/video.ts`, `ispy/analyzer.ts`): new promos are created with
  `registry-links.ts#handoffPromoLinkData` (`publisher_ref_id` from the iSpy publisher, `publication_ref_id` from the
  live `ispy_publications` row whose `linked_calendar_publication_id` is the assigned Publication Setup record when there
  is exactly one, or the iSpy send's publication; `registry_link_source` `auto`; `promo_gurus` from exact name or alias
  matches among that publisher's gurus, `registry-core.ts#handoffLinks`). Never a new registry record. `promoCode` is
  kept on video promos.
- **Set publisher** (`intel/more-actions.ts`): the capture's Promo Analyzer promo gets its publisher and publication
  links through `relinkHandoffPromo` (`setPromoLinks`, `staff`, gurus kept, type refreshed) instead of a text update,
  audited `promo.updated` with `targetType: "promo"`.
- `ispy/read.ts#getCopy` now returns each send's `publisherId` / `publicationId` and the copy's promo advertiser's
  `publisherId`.
- Tests: `features/intel/handoff-links.test.ts` (database), `promo-model/registry-core.test.ts` (handoffLinks),
  `promo-model/review-hints.test.ts`.
- **Imports** (`console/oxfordhub-import.ts`, `console/brain-vault-import.ts#createVaultPromo`,
  `promo-model/copy-import.ts`): no longer write `promos.publisher`, `product` or `gurus`. The OxfordHub review's
  publisher, product and gurus (`oxfordhubLinkHints`), the vault's organization and brand names and folder pub code, and
  the copy import's publisher text go to `linkPromoRegistry` as hints only (unmatched text opens a
  `registry_link_reviews` row; never a new registry record). OxfordHub-imported promos are now audited `promo.created`.
- **Brain notes** (`promos/server.ts#teachAnalysis`): the registry links are filled (`afterReview`) before the review,
  facts and copy notes are written, and the notes' Publisher / Editor / Product lines come from the links
  (`registry-links.ts#loadPromoBrainMeta` / `promoBrainMetaOf`), plus a "Publications registry:" line with the linked ids
  as `registry:<type>:<id>` (the keys of the registry's own Master Brain notes). Detected text is used only for a kind
  with no link.
- Tests: `console/import-registry-links.test.ts` (database), `promo-model/copy-import.test.ts` (publisher linked, text
  not written), `promo-model/promo-brain-meta.test.ts`.

**Follow-up (brain review).**

- **Named but unmatched experts** (`registry-core.ts#handoffLinks`): a hand-off whose extraction named experts and
  matched none links no guru (the publication's one guru or editor comes in only when nobody was named). The unmatched
  names come back as `unmatchedExperts`; `handoffPromoLinkData` now returns `{ data, guruReviews }` and the three
  callers open guru `registry_link_reviews` rows right after the promo is created (`openHandoffGuruReviews`, the same
  `openReview` the link job uses).
- **Detected experts replace automatic gurus** (`registry-links.ts#linkPromoFromText`): when the promo already has
  guru links, a named expert that resolves to a registry guru replaces the `promo_gurus.source = auto` guru-role links;
  `staff` links are never removed.
- **Brain note details** (`promoBrainMetaOf` / `loadPromoBrainMeta`): an unlinked kind shows its open review rows' text
  marked " (unlinked)" before the old and detected text (`loadUnlinkedTexts`); only guru-role links suppress the Editor
  fallback (a copywriter link no longer does).
- **Master Brain sync** (`knowledge.promo-sync`, `console/past-data.ts`, `modules/promo-studio/master-brain.ts`): the
  review and copy notes take their publisher, gurus and product from the registry links (`promoBrainMetaOf` over
  `orgRegistry(index, orgId)`) and add the "Publications registry:" line; text columns only as fallback.
- **Calendar promo notes** (`modules/editorial/brain.ts#promoBrainNote`, `calendar/promos.ts#teachPromo`): a
  "Publications registry:" line with `registry:publication:<id>` from the Setup record's registry publication
  (`registryPublicationForSetup`).
- Tests: `intel/handoff-links.test.ts`, `promo-model/registry-core.test.ts`, `promo-model/promo-brain-meta.test.ts`,
  `modules/promo-studio/master-brain.test.ts`, `calendar/promo-links.test.ts`.
