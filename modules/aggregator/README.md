# Content Aggregator

Feeds that collect articles on any topic. A person says what they are looking for, answers five or six questions the
AI writes for that topic, picks the options, and AI agents fill the feed: they search the web (and X when asked),
remember good sources, read each article, pull out the big idea and the stock tickers, save charts and infographics,
sort articles into data types and write a daily summary. Module id, slug and plan entitlement: `aggregator`
(on the Pro plan). Route: `/aggregator` on the organization's site. Dashboard card: Research & Knowledge.

## Who can use it

- `aggregator.read`: open feeds shared with you or with the organization.
- `aggregator.write` (copywriters get it with the copywriter extras): make feeds, add articles and sources, save website logins.
- Organization admins (`settings.manage`) see and manage every feed, change the organization settings, and may share a login with the organization.
- Feeds are **private** to their owner. The owner can share one with the organization (everyone with the app can view) or with people by email (view or edit).

## Making a feed (`/aggregator/new`)

1. **What you want**: free text, like a brief to a researcher.
2. **A few questions**: 5–6 questions written by the AI for that topic (`aggregator.questions`), mostly multiple choice. Fixed standard questions are used when the AI is not available.
3. **Review and create**: the feed's name and the search plan (`aggregator.plan`): a summary, web searches, X searches, sources to check often (tracked from the start), starting data types, tickers. Optionally start a historical crawl (30 days, 90 days, a year). The options have good defaults, so they show as one line (for example "Every 6 hours · 2 weeks · charts on · private") with **Change options** to open them: how often (every hour, every 6 hours, daily, weekly, only when I run it); **how long it runs** (1 week, **2 weeks — the default**, 1 month, 3 months, until a date, or indefinitely); who collects (PubCommand only, GrokBot only, both); scan X; collect charts (on by default); share with the organization.

Research Extractor's new-project form can open this wizard prefilled ("Also start a Content Aggregator feed"); the feed is then linked to the research project (`research_projects.feed_id`).

## How collecting works (`apps/web/src/features/aggregator/pipeline.ts`)

Each run (`runFeed`), at most 12 new articles:

1. **Discover** (`aggregator.discover`): web search with the feed's searches, skipping muted and avoided sites and favoring tracked ones. Web search works on **any model**: Claude models use Anthropic's search tool, every other model OpenRouter's web plugin (`packages/ai/src/provider.ts`), so admins can change the model freely.
2. **X** (`aggregator.x`, when Scan X is on): a Grok model (`AGGREGATOR_X_MODEL`, default `x-ai/grok-4`) with live X search returns post links; threads are read with Research Extractor's X reader.
3. **Revisit sources**: the newest article links on tracked sources' home pages.
4. **Read each article** (`ingestArticle`): fetch it (a saved website login when one matches the site, else the Research Extractor readers), skip it if the feed has the URL or the same text already (`content_hash`) or its source is muted, then one AI reading (`aggregator.read`): relevant or not, title, big idea, summary, author, date, tickers, data types and which images are charts.
5. **Charts** (`aggregator.charts`, vision): candidate images are checked; charts and infographics are stored (`aggregator_assets`, bytes in the database) with a description and tickers.
6. **Learn**: a short note goes to the Content Library (below); a voice sample too when the source has Learn voice on.

New sites the agents find become **Suggested** sources; people Track or Mute them. Data types: the AI files articles under the feed's enabled types and adds at most two new types per article only when nothing fits; a turned-off type is never used; people rename, merge, add and turn types off. Every night obvious duplicates are merged and the AI merges near-duplicates (`aggregator.types`).

A monthly article limit per organization (Settings, default 3,000; manual and GrokBot articles do not count) stops collecting when reached.

## Jobs

| Job | When | What |
| --- | --- | --- |
| `aggregator.collect` | every 10 minutes | runs due feeds (active, not ended, not manual, PubCommand collects), 3 at a time, at most 9 per tick |
| `aggregator.digest` | hourly at :05 | writes each feed's daily summary at its hour (Eastern, default 7:00) from the articles since the last one (`aggregator.digest`) |
| `aggregator.history` | every 15 minutes | one week of each queued historical crawl, from its start date up to today |
| `aggregator.tidy` | 2:40 nightly | ends feeds past their end date (audited), merges duplicate data types |

## Website logins (`/aggregator/settings`)

For private sites. Methods: **pasted cookie** (works for any site, including two-step sign-in), **login form** (user name and password POSTed to the login page; the session cookie is cached, encrypted), **basic sign-in**. Secrets are encrypted with `AUTH_SECRET` (purpose `aggregator-site-login`), never sent to a page, and sent only to the login's own site (cookies and authorization are dropped if a redirect leaves it). A login is used for its owner's feeds; an admin can share it with the organization. Logins are tested on save and with Test.

## GrokBot (MCP)

A feed whose "Who collects" includes GrokBot can be filled by GrokBot through PubCommand's MCP. Tools (`apps/web/src/features/agents/aggregator-tools.ts`): `list_aggregator_feeds`, `get_aggregator_feed`, `search_aggregator_articles`, `add_aggregator_article`, `add_aggregator_source`. The agent works with its owner's feed access; added articles go through the same reading pipeline, tagged "GrokBot". The settings page has a **Connect GrokBot** section (closed unless a feed or the organization default uses GrokBot) with the Add to GrokBot link, the `mcp.json`, and copy-paste instructions (plus optional organization instructions).

## The Content Library (a separate Brain area)

Everything the feeds learn is also written to `content_library_notes`: one note per article (big idea and summary), voice samples from sources with **Learn voice** on (off by default), daily summaries and chart descriptions. It is **platform-only** (row-level security), has no organization, brand, feed or person column (only a one-way hash to avoid duplicates), is never pushed to brand Brains, and is kept for future content-generation tools.

- **Who reads it**: staff in the console (Master Brain → **Aggregator content**: search words, kind, ticker and dates, a page at a time) and platform agents through the `search_content_library` MCP tool. Organization agents and organization pages never read it. Code: `searchContentLibrary()` in `features/aggregator/library.ts`.
- **Search**: full-text over title and body (a generated `search_vector`, GIN-indexed), plus an exact topic or site match; without words, newest-written first. Topics are stored in lower case.
- **What teaches it**: only on-topic articles, never from a source muted in that feed (even when added by hand). Writing-voice notes only from **tracked** sources with Learn voice on, never from pages read with a website login.
- **Taking back**: removing an article takes back its article and chart notes, and muting a source or turning its Learn voice off takes back its writing-voice note, unless another feed in any organization still holds the same story, chart or learns that voice. Taken-back notes are hidden (`deleted_at`), not erased; writing the same note again brings it back. Deleting a whole feed does not remove what it taught.

## Sending to Research Extractor

From an article: Send to Research Extractor adds it as a source to a project the person can edit, or to a new Editorial project, using the text already stored (no second fetch, so login-only articles work). Extraction runs as for any source. Promo research must be linked to its promo project, so promo research is started in Research Extractor.

## Audit

Every change calls `appendOrgAudit`: `aggregator.feed.*` (`aggregator_feed`), `aggregator.article.*` (`aggregator_article`), `aggregator.source.*` (`aggregator_source`), `aggregator.data_type.*` (`aggregator_data_type`), `aggregator.login.*` (`aggregator_login`, domain and method only), `aggregator.settings.updated`.

## Data

`aggregator_feeds`, `aggregator_shares`, `aggregator_sources` (the organization's source library, one row per site or X account), `aggregator_feed_sources` (state, learn voice), `aggregator_articles`, `aggregator_data_types`, `aggregator_article_types`, `aggregator_assets`, `aggregator_digests`, `aggregator_runs`, `aggregator_logins`, `aggregator_settings`: all tenant-isolated. `content_library_notes`: platform-only. Migrations `20261207100000_content_aggregator` and `20261208100000_content_library_search` (taking back and search).
