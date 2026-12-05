---
title: "Content Aggregator: feeds that collect articles on any topic"
date: 2026-12-05
summary: "New app: Content Aggregator. Say what topic you want to follow and AI agents collect the articles, X posts, charts and tickers for you, sort them and write a daily summary. In Research Extractor you now choose whether a project is for a promo or for Editorial, and you can start a feed on the same topic."
apps: [aggregator, research]
---

**New module `aggregator`** (`modules/aggregator`, route `/aggregator`, permissions `aggregator.read` /
`aggregator.write`, plan entitlement `aggregator`, added to the default plan's modules; Copywriter roles get
`aggregator.write`). Pages under `apps/web/src/app/sites/org/[slug]/aggregator/**`: the feed list, the four-step
`new` wizard (`features/aggregator/wizard-form.tsx`: topic → AI questions → options → search plan), each feed's
tabs (Articles with the side reader, Charts, Sources & types, Daily summaries, Runs, Settings) and the organization
`settings` page (defaults, monthly article cap, website logins, GrokBot panel). Server actions in
`features/aggregator/actions.ts`, each with `appendOrgAudit()`.

**Feed rules** (`modules/aggregator/feed.ts`): frequencies `HOURLY`, `EVERY_6H` (wizard default), `DAILY`, `WEEKLY`,
`MANUAL`; durations 1 week, 2 weeks (default), 1 month, 3 months, until a date, indefinitely (`ends_at` null);
engines `PUBCOMMAND`, `GROKBOT`, `BOTH`. Feeds are private to the owner; `visibility = ORG` gives view to everyone with
the app; email shares give view or edit; org admins manage every feed. URL normalization and a content hash prevent
duplicate articles. AI-suggested data types are matched by normalized name (merged types redirect, turned-off types are
dropped, at most two new types per article).

**Tables** (migration `20261207100000_content_aggregator`, all with tenant RLS): `aggregator_feeds`,
`aggregator_shares`, `aggregator_sources`, `aggregator_feed_sources` (state `SUGGESTED` / `TRACKED` / `MUTED`,
`learn_voice` off by default), `aggregator_articles`, `aggregator_data_types`, `aggregator_article_types`,
`aggregator_assets` (chart images and descriptions), `aggregator_digests`, `aggregator_runs`, `aggregator_logins`,
`aggregator_settings` (`default_engine`, `monthly_article_cap` default 3000, `grok_instructions`), plus the platform
table `content_library_notes`.

**Jobs:** `aggregator.collect` (every 10 minutes, runs feeds that are due), `aggregator.digest` (hourly at :05, writes
each feed's daily summary at its `digest_hour`, Eastern, default 7), `aggregator.history` (every 15 minutes, historical
crawls one week per batch), `aggregator.tidy` (nightly 02:40, ends expired feeds and merges near-duplicate data types).

**AI and search.** Discovery uses web search on any model: Claude models use Anthropic's web search tool; every other
model on OpenRouter uses OpenRouter's web plugin (`webSearchRequest` / `openRouterWebPlugin` in
`packages/ai/src/provider.ts`). Grok (xAI) models search natively, which includes X; the "Scan X" option uses the
`aggregator.x` feature (default `x-ai/grok-4`). New `AI_FEATURES`: `aggregator.questions`, `.plan`, `.discover`, `.x`,
`.read`, `.charts` (Claude only), `.digest`, `.types`, `.voice`, all editable in Console → AI Models.

**Website logins** (`features/aggregator/logins.ts`): pasted cookie, login form or HTTP basic. Secrets are encrypted with
`AUTH_SECRET` (purpose `aggregator-site-login`), never shown again, only sent to the login's own domain, and tested on
save. A login applies to the owner's feeds; an org admin can share it with the organization. Sources on that domain are
linked to the login.

**GrokBot and MCP tools** (`features/agents/aggregator-tools.ts`): `list_aggregator_feeds`, `get_aggregator_feed`,
`search_aggregator_articles`, `add_aggregator_article`, `add_aggregator_source`. The copy-paste instructions are in
`features/aggregator/grokbot.ts`, shown on Content Aggregator → Settings with an install link.

**Content Library** (console → Master Brain → Content Library, `apps/web/src/app/sites/admin/brain/content/page.tsx`,
`features/aggregator/library.ts`): platform-only, not attributed to any organization, brand, feed or person (one-way
hashed references). It stores a short note per article, voice samples (only for sources with Learn voice on), daily
summaries and chart descriptions for future content-generation tools. It is not pushed to brand Brains or the Master
Brain, and organization code never reads it.

**Research Extractor.** `research_projects.kind` (`PROMO` / `EDITORIAL`, default `PROMO`) and `research_projects.feed_id`
(optional link to a feed). The new-project form asks "What is it for?" (`features/research/kind-fields.tsx`);
`createResearchWithLinks` refuses a Promo project without a promo project or Big Idea; Editorial needs no link.
`setProjectKind` changes it in Sharing & settings; unlinked Promo research shows a banner and a "Promo not linked"
badge. The migration set existing projects with no promo project and no Big Idea to `EDITORIAL`. The "Also start a
Content Aggregator feed on this topic" box sends the creator to `/aggregator/new` prefilled (`topic`,
`researchProjectId`), and the new feed is linked back to the project. Aggregator articles can be sent to a project as
sources from the stored text (`features/research/from-aggregator.ts`, no second fetch).
