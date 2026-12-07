---
title: New Promo · Midnight look, and Reset for starter templates
date: 2026-12-07
summary: Promo · Midnight now uses the OxfordHub Midnight Navy look with its yellow gain box, arrow and end dot. Admins can click Reset on any starter template to put it back to its original design.
apps: [charts]
---

`promo-midnight` in `modules/charts/templates.ts` is now built from the imported OxfordHub Midnight Navy style
(`fromOxfordHub`, radial #021a27→#07496a, #7fd8f5 line, Open Sans, endpoint dates) plus the promo overlays. Because
seeding is create-only, existing organizations keep their stored row until an admin clicks **Reset** on the Templates
page: `resetStarterTemplateForm` rewrites name, description, category and style from `STARTER_TEMPLATES`
(admins only, audit `chart.template.reset`). Charts already made from the template are not changed.
