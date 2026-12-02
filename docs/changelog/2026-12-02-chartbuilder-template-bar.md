---
title: "ChartBuilder: templates in tabs above the chart, downloads on top"
date: 2026-12-02
summary: Templates now sit above the chart in Promo, Publication and Mine tabs with small previews, in the same order as the old OxfordHub Chart Builder. The download buttons are at the top, and adding an image no longer leaves a big blank space.
apps: [charts]
---

- **Template bar** (`apps/web/src/features/charts/template-bar.tsx`, new): Promo / Publication / Mine tabs, ◀ name ▶ to step through the tab, a strip of previews drawn with the chart's own data, and an "All templates" link. It replaces the Template dropdown in the Design panel. "Mine" is templates the person created (`createdById`).
- **Order**: starter templates follow the order in code, which is OxfordHub's order for the imported ones, with XAI Template last (`listTemplates` in `server.ts`); team templates follow by creation date. The Templates page is grouped into Promo and Publication.
- **Downloads** (PNG, JPG, SVG, SVG + fonts, PDF, AI) moved to a bar above the chart, in chart and template mode.
- **Layout**: on desktop both editor columns scroll on their own, so a selected item's settings under the chart never stretch the page.
