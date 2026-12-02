---
title: "ChartBuilder: templates in tabs above the chart, downloads on top"
date: 2026-12-02
summary: Templates now sit across the top in Promo, Publication and Mine tabs with small previews (logos included) that update when you save a template, in the same order as the old OxfordHub Chart Builder. The chart stays in view while you scroll the settings, and the download buttons sit right above it.
apps: [charts]
---

- **Template bar** (`apps/web/src/features/charts/template-bar.tsx`, new): Promo / Publication / Mine tabs, ◀ name ▶ to step through the tab, a strip of previews drawn with the chart's own data, and an "All templates" link. It replaces the Template dropdown in the Design panel. "Mine" is templates the person created (`createdById`).
- **Order**: starter templates follow the order in code, which is OxfordHub's order for the imported ones, with XAI Template last (`listTemplates` in `server.ts`); team templates follow by creation date. The Templates page is grouped into Promo and Publication.
- **Downloads** (PNG, JPG, SVG, SVG + fonts, PDF, AI) moved to a bar above the chart, in chart and template mode.
- **Layout**: the template bar runs full width on top; the left column (save panel first, then Data, Design, Headline, Annotations) has no scrollbar of its own and scrolls with the page; the chart column (downloads, chart, selected item's settings) is sticky on desktop. `.pc-main` opts out of `overflow` on this page only (`globals.css`, `:has([data-charts-editor])`), because a scroll container that never scrolls turns sticky off.
- **Previews**: the template bar and the Templates page draw image overlays (logos); saving or saving-as-new a template updates its preview at once.
