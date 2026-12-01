---
title: "Brands added in Publications reach their organization"
date: 2026-12-01
summary: A brand you add in the console's Publications, under one of our publishers, now also appears in that organization's brands. If the organization already has a brand with that name, the two are linked instead.
apps: [publications, settings]
---

- New `features/publications/org-brand.ts`: `ensureOrgBrandForRegistryBrand` and `syncRegistryBrandsToOrganizations`.
- A registry brand under a publisher linked to an organization links the organization's same-named brand (name or alias, `canonListName`), else a new brand is made with its General workspace; `ispy_brands.linked_brand_id` is set and the brand's publications carry the brand and organization.
- Runs on quick add, Manage → save brand (when no PubCommand brand is picked), saving a publisher with an organization, Link to publisher, and nightly in `ispy.sync-publication-setup` (first step), which repairs brands added before (for example Money and Markets under Banyan Hill Publishing).
- Audited: organization `brand.created` (via `registry`), platform `ispy.brand.linked`. Groups and affiliates are skipped; a brand another registry brand already holds is left alone.
