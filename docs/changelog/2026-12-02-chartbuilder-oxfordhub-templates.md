---
title: "ChartBuilder: the OxfordHub templates are here"
date: 2026-12-02
summary: The chart templates from the old OxfordHub Chart Builder are now in ChartBuilder's Template menu. Every organization gets the promo looks, The Oxford Group gets Oxford Club Clean, and Monument Traders Alliance gets its own templates.
apps: [charts]
---

- **Import** (`modules/charts/oxfordhub-templates.ts`, `modules/charts/oxfordhub.ts`): the templates as they were live in the old app on 2026-12-02, stored as their old styles and converted when the starters load. Conversion keeps fonts, backgrounds, gradients, glows, boxes, sub-lines, bands, dots and arrows; the old "hockey stick" arrow bend is converted to the new curve; the old tight "Fit the data" becomes `yAxis.fit = "tight"`. Logos inside old templates are not carried over (their files live in the old app).
- **Who gets what** (`templates.ts` `startersFor`, `ORG_TARGETS`): 19 promo templates (Midnight Navy, Black Arrow, Green Pill, Yellow Growth, Blue Pill Arrow, Two-Tier Navy, Neon Green, Grid Swoop, White Card on Navy, Highlighter Light, Glow Night, Italic Red, DPS Purple, Candles + Band, Gradient Grid, Title Band Dark, Marker Note, Two-Tier Gold, Blue Card) go to every organization. Oxford Club Clean goes to organizations named Oxford. MTA Light, XAI Template, MTA Dark, First Move Template, First Move Template Light, MTA Candles Dark, MTA Candles Light, MTA Candles Light (Copy), Matt’s Private Wire and Early Opportunities Light go to Monument Traders Alliance (an organization named Monument Traders Alliance / MTA, or one with such a brand).
- **Seeding** (`apps/web/src/features/charts/server.ts` `ensureStarterTemplates`): create-only by slug (`oxfordhub-…`), the first time an organization's templates are listed; existing and deleted rows are never touched. No database changes.
- **New Y-axis option**: Range → "Fit the data (tight)" hugs the high and low so the move fills the plot (`theme.yAxis.fit`).
