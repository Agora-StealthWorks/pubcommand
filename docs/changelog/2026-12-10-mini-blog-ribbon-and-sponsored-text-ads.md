---
title: Mini-Blog ribbon space ads and sponsored text ads
date: 2026-12-10
summary: Mini-Blogs have a new ad type, the Ribbon space ad, a news-style card with a headline, a short line, a source name and an image on the right. Text ads can now say "[Sponsored by …]" and can show as a plain bold link without the grey box.
apps: [miniblog]
---

**Ribbon space ad.** A new custom ad type, `ribbon`, in every ad slot and in the ad library. The ad holds `headline`, `text`, `source`, `sourceIconId`, `imageId` and `link`, plus the shared ad style: background, border, headline color and sizes, with no alignment. It renders as one `<a class="mb-ribbon">` with `rel="nofollow sponsored noopener"`. The link is tracked like every ad link. Both images must be the Mini-Blog's own uploads (`keepOwnImages`). On phones the image shrinks to 80px.

**Text ad sponsor line and look.** Text ads gain two optional fields:
- `sponsor`: rendered after the text as `[Sponsored by …]`.
- `look`: `box` (the default grey box) or `plain`, a bold underlined link with the sponsor line in plain text and no box.

The text ad's text and link stay in the post's `<slot>_ad_text` / `<slot>_ad_link` columns. The two new fields are saved in `<slot>_ad_custom` as `{ type: "text", sponsor, look }`, and only when one is set. `resolveAd` merges them back. Older text ads are unchanged. No migration.
