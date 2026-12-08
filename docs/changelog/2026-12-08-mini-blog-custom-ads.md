---
title: "Mini-Blog: space ads, ad stacks, a bottom ad and an ad library"
date: 2026-12-08
summary: "Mini-Blog posts can now show a space ad (headline, picture, text and a link or button, with an optional colored box behind it) or a stack of up to four small space ads under a header like “Further reading”. Posts have a new bottom ad spot, before or after the action box. Save any ad to the ad library to reuse it on other posts."
apps: [miniblog]
---

## Custom ad types

- Each ad slot's **Custom ad** now has three types (`modules/miniblog/custom-ads.ts`): **Text ad** (unchanged, the grey box), **Space ad** (headline link, uploaded image, short text, then a "Details here" link or a button; layout "headline, image, then text" or "image on the right") and **Space ad stack** (a header and up to 4 small space ads).
- Space ads and stacks can have a background and border color (`#rrggbb`, validated; rendered as an inline style).
- Space ads and stacks are stored as JSON per slot (`text_posts.top_ad_custom`, `content_ad_custom`, `bottom_ad_custom`); text ads keep their text and link columns. The choice values are `none | text | space | stack | lib:<id> | code:<zone id>`.
- Images upload through `uploadAdImage` into `funnel_assets` (kind `post_image`) and are kept by id; only the Mini-Blog's own images are accepted on save.
- Every ad link is a tracked Ad link labelled with its headline, so each item of a stack shows on its own in the post's link table.

## Bottom ad

- New slot at the end of the post (`text_posts.bottom_ad`, `bottom_ad_text`, `bottom_ad_link`, `bottom_ad_custom`), placed **before or after** the "Action to take" box (`bottom_ad_position`, default after). Ad-zone clicks in it are tracked like the others (`adzone:bottom:<zone id>`).

## Ad library

- `text_sites.ad_library` (JSON, up to 100 ads) holds reusable custom ads. A post slot points to one with `lib:<id>`; the library ad is the one record, so editing it changes every post that uses it (their tracked links are re-synced), and removing it sets those slots to no ad.
- Ads tab → **Ad library**: name, type, posts using it, clicks and click rate on its own links, with Edit, Remove and + Add an ad (`miniblog.write`). On a post, naming the ad under "Save to ad library as" adds it and points the slot at it (no copy stays on the post).
- Audited as `miniblog.ad_library.added`, `.updated`, `.removed`.

Migration `20261210100000_miniblog_custom_ads` adds the columns with defaults (no rewrite of existing rows).
