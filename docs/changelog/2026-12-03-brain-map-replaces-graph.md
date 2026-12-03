---
title: "The Brain Map replaces the Graph tab"
date: 2026-12-03
summary: "The Brain's Graph tab is gone. The Map tab now shows how everything in your Brain connects, and old Graph links open the Map."
apps: [knowledge]
---

- Removed the **Graph** tab from the Brain tab bar (`app/sites/org/[slug]/knowledge/layout.tsx`) and from the
  console's Brain tabs (`features/main-brain/parts.tsx`).
- `/knowledge/graph` and the console's `/brain/graph` now redirect to the Brain Map (`/knowledge/map`, `/brain/map`).
- Deleted the SVG graph drawing (`features/brain/graph-view.tsx`) and its note loader (`graphNotes`). The knowledge
  manifest lists **Brain Map** instead of **Graph**. `modules/knowledge/graph.ts` stays (tested layout code).
