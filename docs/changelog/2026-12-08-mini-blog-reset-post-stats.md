---
title: Reset a Mini-Blog post's stats
date: 2026-12-08
summary: Each Mini-Blog post now has a Reset stats button, so views and clicks start again from zero (for example after testing your own links). Undo reset brings the old numbers back.
apps: [miniblog]
---

The post page's **Stats** panel has **Reset stats** (with a confirm step) and, after a reset, **Counting from <date>** with **Undo reset**. It needs `miniblog.write`.

A reset sets the new `text_posts.stats_reset_at` column (migration `20261211100000_miniblog_post_stats_reset`). The stats queries in `features/miniblog/stats.ts` leave out that post's `text_views` and `text_link_clicks` rows from before it: post stats, traffic tables, Mini-Blog totals, the Ads tab's library ad stats and the Calendar. The Brain note's view count follows it too. No rows are deleted, so undo clears the column. Both actions are audited (`miniblog.post.stats_reset`, `miniblog.post.stats_reset_undone`). Tested against the database in `features/miniblog/stats-reset.test.ts`.
