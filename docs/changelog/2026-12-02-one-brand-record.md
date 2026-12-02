---
title: "Each brand is now one record"
date: 2026-12-02
summary: "A brand that belongs to an organization is now one record, whether you see it in Publications or in the organization's Settings. Renaming, moving or removing it changes it everywhere at once, so old brand names no longer linger in one place."
apps: [console, settings, ispy, knowledge]
---

- Migration `20261202230000_one_brand_record`: every live registry brand (`ispy_brands`) linked to an organization
  brand (`brands`) takes that brand's id (publications follow by `ON UPDATE CASCADE`; Brain note keys
  `registry:brand:<id>` and `brand-unlinked:<id>` settings renamed; `ispy.brand.id_changed` audited per brand).
  Removed brands lose their link; of several live registry brands linked to one organization brand the oldest keeps it.
  New partial unique index: one live registry brand per organization brand.
- `features/publications/one-brand.ts`: `reidentifyBrand`, `unifyBrandIds`, `brandIdRedirects`/`currentBrandId`,
  `orgBrandLeftovers`, `brandDrift`. `ensureIspyBrand` and `ensureOrgBrandForRegistryBrand` make pairs with one id;
  Edit brand / Manage save give a newly linked registry brand its organization brand's id; old brand page links redirect.
- Folding a linked brand (`foldEmptyBrand` → `foldOrgBrand`) moves Setup records, Brain notes, editors and Master Brain
  copies to the kept organization brand and deletes the old one; refused while it has other data.
- The platform AI agent's create/rename/delete brand tools now run the organization-brand hooks.
- Nightly `ispy.sync-publication-setup` unifies drifted pairs and logs name differences.
- Rules: AGENTS.md "One record per real thing" and `docs/DATA-MODEL.md` "One brand record".
