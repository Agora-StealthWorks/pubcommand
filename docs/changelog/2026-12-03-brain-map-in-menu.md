---
title: "Brain Map is in the left menu"
date: 2026-12-03
summary: "You can now open the Brain Map straight from the left menu: open Brain and click Brain Map under it."
apps: [knowledge]
---

- The knowledge module's manifest nav adds **Brain Map** (`/knowledge/map`, `knowledge.read`), so the organization
  sidebar shows it under **Brain** (sub-items come from `manifest.nav.slice(1)`, `lib/apps.ts`).
- The console sidebar's Master Brain group lists **Brain**, **Brain Map** (`/brain/map`), **BrainChat**
  (`features/navigation/admin-nav.ts`); the deepest matching link is highlighted, so `/brain/map` lights Brain Map.
- The **Map** tab inside the Brain stays.
