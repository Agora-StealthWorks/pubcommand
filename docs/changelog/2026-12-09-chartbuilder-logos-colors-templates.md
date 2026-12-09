---
title: "ChartBuilder: easier logos, Up and Down colors, and predefined templates"
date: 2026-12-09
summary: "In ChartBuilder you can now drop or paste a logo onto the chart, use more image types, and add a logo your team uploaded before. Up and Down colors sit next to every Color by performance switch, and arrows have the OxfordHub swoop again. The Promo and Publication tabs show the ready-made templates everyone shares, and your team's other templates are under a new Team tab."
apps: [charts]
---

**Images and logos**
- **+ Image** accepts PNG, JPG, SVG, WebP, GIF (and AVIF, BMP). Anything other than PNG/JPEG is converted to PNG in the
  browser before upload (`apps/web/src/features/charts/image-upload.ts`; SVG drawn 2000 px wide, transparency kept), so the
  server and every export only handle PNG/JPEG. 5 MB limit. Uploads log `chart.asset.uploaded`.
- Drag-and-drop and paste onto the chart preview add an image (`editor.tsx`).
- **Your team's images and logos** lists the organization's earlier uploads (`listImagesAction`) to add one again.

**Up / Down colors**
- `theme.candle` up/down can now be set under every "Color by performance" switch (headline, callout, arrow, dot) as well as
  in Design (labeled **Up color** / **Down color**). One pair per chart.

**Arrows**
- `curve: "hockey"` reproduces the old OxfordHub arrow (flat start, steep finish; head = width × head size; filled head
  covers the shaft end). Imported OxfordHub templates, Promo · Midnight and new arrows use it; arrows without `curve`
  stay an even bow (`"arc"`). Arrow settings have **Swoop**: Hockey stick (OxfordHub) / Arc (`modules/charts/render.ts`,
  `spec.ts`, `oxfordhub.ts`).

**Templates: app-wide, organization, team**
- New table `chart_platform_templates` (migration `20261215100000_chart_platform_templates`) owns app-wide templates;
  every organization holds a linked copy in `chart_templates.platform_template_id`. A console save rewrites every copy in
  the same transaction (`platform-templates.ts` `syncCopies`). Copies cannot be edited or reset in an organization
  ("Save as new template" makes the organization's own version). Seeded once, create-only by slug, from the shared
  code starters (those without `orgs`).
- Console → Admin Settings → **ChartBuilder templates** (`/chart-templates`, `platform.modules.manage`): list by
  Promo / Publication, **Edit** (the chart editor in console mode: no downloads, charts or images), **New template**,
  ↑ ↓ order, **Remove** / **Restore**. Audit `chart.platform_template.*` via `appendPlatformAudit`.
- Organization Templates page: badges **App-wide** / **Your organization's** / **Team**. `charts.write` admins get
  **Make predefined** / **Make a team template** (`setTemplatePredefinedForm`, audit `chart.template.predefined` /
  `.unpredefined`) and **Hide** on app-wide copies (soft delete; **Show again** under **Deleted and hidden templates**).
  A template removed in the console is hidden everywhere; Restore shows it again except where the organization hid it.
- Template bar (`template-bar.tsx`): Promo / Publication list predefined templates (app-wide, then organization);
  new **Team** tab for everyone else's; **Mine** for your own. Team and Mine show only when they have templates.
- `ensureStarterTemplates()` creates the copies. A starter row an organization had edited (has a
  `chart.template.updated` event) is kept as the organization's predefined "<name> (team version)" and a fresh copy is made.
- Staff note: to change an app-wide template, edit it in the console; organizations cannot change it themselves.
