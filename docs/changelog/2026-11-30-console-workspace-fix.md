---
title: Console fix: AI agents, BrainChat data and the console apps work again
date: 2026-11-30
summary: Since about 13:00 UTC today, the console's AI agents failed, BrainChat could only read the Brain, and the console's own apps could not open. That is fixed, and the setting that caused it is now locked.
apps: [console]
---

- **Cause.** The console workspace's slug was changed (the organization still exists; nothing was lost). After the next restart, `ensureConsoleOrganization()` (`apps/web/src/lib/console-workspace.ts`) found no organization with the slug `pubcommand-console`. It then tried to create one, and the slug-history trigger refused (`P0001 slug is retained for redirect`). Every caller failed: `/api/mcp` returned 500, BrainChat's shared tools fell back to the Brain only, and the console Promo Analyzer and VidRipper failed.
- **Fix.** The console organization is looked up by its slug or, failing that, through `organization_slug_history`, with the RLS bypass. A warning is logged when that happens.
- **Guard.** `changeOrganizationSlug()` (`packages/db/src/platform.ts`) now refuses to change the console workspace's slug, which covers all three callers: org Settings, the console override and the platform agent tool.
- **Test:** `features/platform-admin/console-workspace.test.ts`.
- **Data fix** (approved by Stephen; a manual Postgres backup was taken first, "Before console slug restore 2026-11-30"): migration `20261130160000_restore_console_slug` puts the slug `pubcommand-console` back on the console organization and removes it from the slug history. It is guarded: it changes nothing unless no organization holds the slug and the history row exists.
