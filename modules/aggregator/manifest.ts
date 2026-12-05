import { defineModule } from "@pubcommand/core";

export const manifest = defineModule({
  id: "aggregator",
  slug: "aggregator",
  name: "Content Aggregator",
  description: "Topic feeds of articles, X posts, charts and tickers collected by AI agents, with a daily summary.",
  nav: [{ label: "Content Aggregator", href: "/aggregator", permission: "aggregator.read" }],
  routes: [
    { path: "/aggregator", title: "Content Aggregator" },
    { path: "/aggregator/new", title: "New feed" },
    { path: "/aggregator/settings", title: "Content Aggregator settings" },
  ],
  permissions: [
    { key: "aggregator.read", description: "Open feeds you own or that are shared with you" },
    { key: "aggregator.write", description: "Create feeds, add articles and sources, and change feed settings" },
  ],
  events: [{ name: "aggregator.articles.collected", description: "New articles were added to a feed" }],
  jobs: [
    { name: "aggregator.collect", description: "Collect new articles for feeds that are due" },
    { name: "aggregator.digest", description: "Write each feed's daily summary" },
    { name: "aggregator.history", description: "Run historical crawls in batches" },
    { name: "aggregator.tidy", description: "End expired feeds and merge near-duplicate data types" },
  ],
  settingsSchema: {
    type: "object",
    additionalProperties: false,
    properties: {},
  },
  planEntitlement: "aggregator",
});
