# 2026-12-08 · Mini-Blog stats, custom ads per post, working ad zones

## Shipped
- PR https://github.com/Agora-StealthWorks/pubcommand/pull/214: per-post time on page, read to the end, what was clicked (links, button, custom ads, ad zones), and traffic by utm_/custom parameter, referrer and device; ad slots as No ad / Custom ad for this post / Saved ad zone; ad network code now actually runs on public pages; click-to-load sandboxed previews; no SMS default or SMS-centric copy.
- Migration `20261210090000_miniblog_engagement_stats` (nullable columns, index swap, lock_timeout 5s).

## Open
- The Brain note per post is written at publish time only, so it never learns the post's results. A nightly job that refreshes each post's note with views, time on page, top links and top sources would let the Brain learn what content performs.
- No DB test yet for `handleBeacon` / `recordZoneClick` / `loadPostTraffic` (QA suggestion).
- Not checked in a browser: confirm a real Kevel/Taboola tag fills on a live Mini-Blog post.

## Lesson
- React `dangerouslySetInnerHTML` (and any innerHTML) never runs `<script>` tags: ad network tags must be re-created as script elements. That is why "ad zones don't seem functional".
- On this Mac `pnpm` is not on PATH; `npx -y pnpm@10.33.4` works. The web DB tests' global setup shells out to `pnpm`, so they fail locally for that reason only.
