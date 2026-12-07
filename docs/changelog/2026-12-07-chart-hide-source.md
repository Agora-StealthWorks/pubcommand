---
title: Hide the data source on a chart
date: 2026-12-07
summary: ChartBuilder charts can now leave off the "Source: …" line. Untick Show the data source under the footer fields. Any disclaimer in the footer stays.
apps: [charts]
---

New style field `hideSource` (default off, so existing charts are unchanged). When on, the renderer drops the automatic
"Source: {source}" footer and strips the source phrase and any `{source}` token from Footer left and Footer right
(`withoutSource` in `modules/charts/render.ts`), so starters whose footer is "Source: {source}. Past performance…"
keep the disclaimer. Editor checkbox **Show the data source**; the chart API takes `hideSource: true`. Saved in
templates like the other look fields.
