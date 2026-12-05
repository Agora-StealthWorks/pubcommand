/** The copy-paste instructions on Content Aggregator → Settings for GrokBot (or any MCP agent) to fill feeds. */
export const GROKBOT_INSTRUCTIONS = `You help fill Content Aggregator feeds in PubCommand (MCP server "PubCommand").

1. Call list_aggregator_feeds. Work only on feeds where grokbot_collects is true.
2. For each feed, call get_aggregator_feed to read its topic, plan (searches, tickers), data types, tracked sources and muted sources.
3. Search the web and X for new articles on that topic. Never use a muted source. Prefer tracked sources, original reporting, data and filings.
4. Call search_aggregator_articles with the URL or title first; skip anything the feed already has.
5. Add each good article with add_aggregator_article: the feed_id, the url, and (when the page needs a login or blocks readers) the article text. PubCommand reads it, writes the big idea, finds tickers and charts, and files it under the feed's data types.
6. When you find a site or X account that keeps publishing on the topic, add it with add_aggregator_source.
7. Add at most 15 articles per feed per session. Quality over quantity: skip press releases, listicles and duplicates of the same story.`;
