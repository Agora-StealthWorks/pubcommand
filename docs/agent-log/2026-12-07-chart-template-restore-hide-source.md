# 2026-12-07: ChartBuilder template restore + hide data source

## Shipped
- https://github.com/Agora-StealthWorks/pubcommand/pull/197: Templates page lists **Deleted templates** with **Restore** (audit `chart.template.restored`). Starter seeding never recreates a deleted starter, so this is the only way back.
- https://github.com/Agora-StealthWorks/pubcommand/pull/198: `hideSource` style field, editor checkbox **Show the data source**, API + agent tool field. Strips "Source: {source}" from both footers, keeps disclaimers.

## Open
- Promo · Midnight was already present (not deleted) in The Oxford Group when checked in production. Asked Stephen where it was missing.
- Pre/post-market: already exists (`data.extended`, off by default) but only for Hourly / 5-minute intervals. Asked whether daily charts should get it too (e.g. the latest pre-market / after-hours price as the last point).

## Lesson
- pnpm is not on PATH on Stephen's Mac: use `npx -y pnpm@10.33.4 …` (matches `packageManager`).
- `gh pr merge --auto` is refused (auto-merge disabled on the repo): watch checks, then merge.
- Right after a Railway deploy reports SUCCESS, the site can 502 for ~30-60 s while it boots.
