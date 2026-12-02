---
title: "Duplicated funnels keep their images; the episode list setting moved to Design"
date: 2026-12-02
summary: "Duplicating a funnel now copies all its images too, so the copy no longer shows broken pictures. The setting for where the episode list goes (a strip above the video or a list beside it) is now in the Design tab."
apps: [funnels]
---

- **Duplicate copies images.** Uploaded images belong to one funnel (`/l/<slug>/asset/<id>` only serves the funnel's own images), and Duplicate used to copy the references but not the images, so every uploaded image was broken on the copy. Duplicate now copies each uploaded image the funnel uses to the new funnel and swaps every reference (columns, design and block JSON including drafts, module resources, nav items, hosts, rich text paths) to the copies (`modules/funnels/asset-copy.ts`). The audit entry records how many images were copied.
- **Copies made before this fix** still point at the original's images. Delete the copy and duplicate again, or use Design → **Copy design from another funnel** for the design images.
- **Episode list layout** (`navLayout`, blur locked thumbnails) moved from Countdowns & bars to **Design → Episode list**, with its own Save button (saved section `episodenav`).
