---
title: "Mini-Blog: richer post stats, custom ads per post and working ad zones"
date: 2026-12-08
summary: "Each Mini-Blog post now shows average time on page, how many people read to the end, exactly which links and ads were clicked, and where readers came from by utm_ and custom tracking codes. You can write a custom ad on the post itself or pick a saved ad zone (Kevel, Taboola…), and ad zones now show a live preview and really run on the public page."
apps: [miniblog]
---

## Stats

- A first-party tracker on public pages measures **time on page** (while the page is visible and in use, capped at 30 minutes) and **scroll depth**, sent once by beacon when the reader leaves (`POST /b/<site>/px`). Stored on the visitor's latest view (`text_views.active_ms`, `scroll_pct`).
- Each view stores the visitor's **tracked URL parameters** (the organization's Funnels list, utm_* by default, custom keys allowed; first or last touch), the **referrer host** and the **device**. Clicks carry the parameters the visitor arrived with (`text_link_clicks.params`, kept in the `mb_prm` cookie).
- **Ad-zone clicks**: a click inside an ad network's code (a link, or focus moving into its iframe) is stored on a `text_links` row with url `adzone:<slot>:<zone id>`, kind Ad, so it sits in the post's link table. It is an estimate (one per visitor, post and zone per minute; needs a recorded view). Beacons need an Origin header and a view of the post by that visitor in the last 6 hours.
- The post page's Stats: views, unique views, avg time on page, read to the end, clicks, unique clickers, CTR, ad clicks, **what was clicked**, and **where readers came from** (a table per tracked parameter, referrer and device with views, unique, clicks and CTR). Posts table and Stats tab show avg time.
- Migration `20261210090000_miniblog_engagement_stats`: nullable columns only, plus an index on `text_views (post_id, visitor_id, created_at)` replacing `(post_id, visitor_id)`.

## Ads

- Each ad slot on a post is now a clear choice: **No ad**, **Custom ad for this post** (text + link, the T-Letter top ad) or **Saved ad zone**.
- Ad network code on public pages now runs: scripts inserted as HTML never executed, so ad zones showed nothing. Scripts are now re-created so they load (`AdCodeRunner`).
- The Ads tab is now **Ad zones**: a map of where the top and content ads sit, and each zone with a live preview (sandboxed iframe, no access to PubCommand; loaded on click so it does not count fake impressions) and the posts that use it. The post editor previews zones the same way instead of a grey placeholder.

## Mediums

- The screens no longer assume SMS: a new Mini-Blog starts on the first medium in the organization's list (database default Email), and the copy talks about any medium.
