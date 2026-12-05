# 2026-12-05: Content Aggregator

## What shipped
- New app **Content Aggregator** (`modules/aggregator`, `/aggregator`):
  - Topic feeds built with a 4-step wizard: a 2-week default end date, or run until stopped.
  - Cards with title, big idea, source and where each article was found. A reader shows the full text and the original link.
  - Data types the AI creates; each can be turned off, renamed or merged. Sources can be tracked, suggested or muted, and Learn voice is off by default.
  - Tickers, charts and infographics are stored, and a daily summary is written for each feed.
  - Historical crawl, X scan (Grok live search), manual adds, website logins (encrypted), and organization sharing.
  - The collect, digest, history and tidy jobs run on a schedule.
- GrokBot through MCP: `list_aggregator_feeds`, `get_aggregator_feed`, `search_aggregator_articles`, `add_aggregator_article` and `add_aggregator_source`. An agent never gets more access than its owner.
- Web search in `packages/ai` uses OpenRouter's web plugin for non-Claude models. Claude models keep Anthropic's search tool.
- Console → Master Brain → **Content Library**: a platform-only area, not attributed to any business, kept for future content generation.
- Research Extractor projects are now **Promo or Editorial**. Promo projects must link a promo project. A new project can start a feed, and articles can be sent from a feed into a project.

## Still open (need Stephen's OK, proposed by the ui and brain agents)
- UI:
  - A phone-friendly reader.
  - Merge wizard steps 3 and 4.
  - Collapse the GrokBot panel.
  - Rename the Content Library tab.
  - Show Learn voice only on Tracked sources.
- Brain:
  - Soft-delete library notes when an article is deleted or a source is muted.
  - A `search_content_library` MCP tool.
  - Trigram indexes for library search.

## Lesson
- `main-brain/books.test.ts` (Book Library) fails locally on a clean `origin/main` worktree too: 4 tests stay in READING. It is not caused by your change; let CI judge it.
- Composite `(id, organization_id)` foreign keys must be written in raw SQL in the migration. Prisma reports them as drift, which is expected.
- A module file imported by a client component (`"use client"`) must not import `node:*` (for example `node:crypto`). Lint, typecheck and tests all pass, and only the web build fails. Keep server-only helpers in their own file (`modules/aggregator/hash.ts`).
