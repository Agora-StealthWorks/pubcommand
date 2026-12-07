---
title: Watch VidRipper videos in PubCommand
date: 2026-12-07
summary: A video captured with VidRipper now plays right on its VidRipper page, above the transcript. Its promo in Promo Analyzer plays it too, in More → Copy, and read-only promo pages have a Watch the video button.
apps: [vidripper, promo-studio]
---

The video plays from its original host in that host's own player, from the capture's `media_url`
(`modules/intel/embed.ts#videoEmbed`): Wistia (`fast.wistia.net/embed/iframe/<id>`), YouTube (youtube-nocookie embed),
Vimeo (`player.vimeo.com/video/<id>`, keeping a private link's hash) and Brightcove player URLs, in a sandboxed iframe; a
direct https video file in a `<video>` element. Vidalytics and JW Player API links have no public player, so the page
links to the captured page instead. Nothing new is stored and the video file is still never kept.

- `features/intel/video-player.tsx`: `VideoPlayer` and `capturedVideoFor(promoId, source)` (source `intel-video:<id>`, else
  `intel_videos.analyzer_promo_id`; read across organizations because captures can live in the console, only after the
  page allowed the promo).
- VidRipper video page: **The video** box above the screenshots and transcript (not for transcript-page captures).
- Promo record: **More → Copy** plays it above the downloads and transcript. Shared promo page (only when the copy is
  shared) and market promo page: **Watch the video**. The market page's top line now reads "Captured by the PubCommand
  team from another company's marketing · read-only" instead of "Market promo".

Tests: `modules/intel/embed.test.ts`.
