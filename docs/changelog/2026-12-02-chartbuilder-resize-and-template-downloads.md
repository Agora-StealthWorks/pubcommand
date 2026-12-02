---
title: "ChartBuilder: resize on the chart, downloads while editing templates"
date: 2026-12-02
summary: Click a logo, headline, text, callout or dot on the chart and drag the square corner handle to resize it. Its settings now show right under the chart. While editing a template you can also download PNG, JPG, SVG, PDF or AI.
apps: [charts]
---

- **Resize handle** (`apps/web/src/features/charts/editor.tsx`): the selected overlay gets a dashed outline, measured from the rendered SVG after each render, and a corner handle. Dragging it scales images (`w`), text sizes (headline with its sub-line and box padding/corners, text, callout) and dots (radius and label size) from their size when the drag started. Arrows keep their end handles.
- **Settings under the chart**: the selected item's controls (`Inspector`) moved from the bottom of the Annotations panel to under the preview, so they are next to what you clicked.
- **Template mode downloads**: PNG, JPG, SVG, SVG + fonts, PDF and AI. Like every download, the example is saved as a chart first so each figure can be traced; the template is not changed.
