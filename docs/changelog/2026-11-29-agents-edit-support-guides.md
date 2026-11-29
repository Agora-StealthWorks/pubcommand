---
title: AI agents can now edit and take down help guides
date: 2026-11-29
summary: A platform AI agent, like GrokBot, can now rewrite Platform Support guides and take a guide down, when a super admin allows it to make admin changes. Staff can also take a guide down in the console, and it stays down until they restore it.
apps: [support, console, ai-agents]
---

- New MCP tools for platform agents with `allowAdminActions`: `support_tutorial_update` (slug plus only the changed fields: title, summary, `text` Markdown, audience, app, section, order) and `support_tutorial_retire` (take down, or `restore=true`). Code: `features/agents/support-tools.ts`, shared rules in `features/platform-support/editing.ts` (also used by the console's Save). Audited `platform_support.article.updated|retired|restored` with the agent id; generated articles refuse.
- Migration `20261129240000_support_article_retired`: `platform_support_articles.retired_at` / `retired_by_id`. `planArticleSync()` keeps a retired row as is, so the repository sync never brings it back while its file exists. Console: **Take this guide down** / **Restore this guide** on the guide page.
