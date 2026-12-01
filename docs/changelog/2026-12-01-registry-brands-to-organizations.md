---
title: "Brands added in Publications reach their organization"
date: 2026-12-01
summary: A brand you add in the console's Publications, under one of our publishers, now also appears in that organization's brands, and a brand an organization adds in Settings appears in Publications. Renames follow on both sides.
apps: [publications, settings]
---

- New `features/publications/org-brand.ts`: `ensureOrgBrandForRegistryBrand` and `syncRegistryBrandsToOrganizations`.
- A registry brand under a publisher linked to an organization links the organization's same-named brand (name or alias, `canonListName`), else a new brand is made with its General workspace; `ispy_brands.linked_brand_id` is set and the brand's publications carry the brand and organization.
- Runs on quick add, Manage → save brand (when no PubCommand brand is picked), saving a publisher with an organization, Link to publisher, and nightly in `ispy.sync-publication-setup` (first step), which repairs brands added before (for example Money and Markets under Banyan Hill Publishing).
- Audited: organization `brand.created` (via `registry`), platform `ispy.brand.linked`. Groups and affiliates are skipped; a brand another registry brand already holds is left alone.
- The other direction: Settings → Brands add (`onOrgBrandCreated`), rename (`onOrgBrandRenamed`, old name kept as an alias) and remove (`onOrgBrandDeleting` clears registry links to the brand and its Publication Setup records first). Console renames reach the organization brand (`renameOrgBrandOf`).
- One link path, `applyRegistryBrandLink` (Edit brand, Manage → save brand): publications follow; refused while the brand's publications have Setup records in another brand; a staff unlink is remembered (`brand-unlinked:<id>`), so the automatic link does not undo it.
- Removing a registry brand that is linked to an organization brand is refused (bulk remove and Manage), like a linked publisher.
- Manage and iSpy console publisher forms: changing the organization runs Link to publisher / Unlink instead of writing the column; linked publishers cannot be groups or affiliates.
