import { can } from "@pubcommand/core";
import { appendOrgAudit, loadAccessSubject, rawPrisma, tenantDb } from "@pubcommand/db";
import { moduleRegistry } from "@pubcommand/modules";
import { canEditFeed, feedAccess, normalizeArticleUrl, parseSourceInput, sourceLabel, type FeedAccess } from "../../../../../modules/aggregator/feed";
import { feedPlan, ingestArticle } from "../aggregator/pipeline";
import { agentCan, type AgentContext } from "./context";
import { ToolError, limit, str, uuid, type Tool } from "./tool-kit";

/**
 * Content Aggregator for AI agents (GrokBot): read feeds and add articles and sources to them. Organization agents
 * only. An agent works with its owner's access: the feeds its owner can see, and it adds only to feeds its owner may
 * edit whose "Who collects" includes GrokBot. Articles go through the same reading pipeline as the PubCommand agent
 * (tagged "grokbot"), so dedupe, muted sources, data types, tickers, charts and the Content Library all apply.
 */

const entitled = (ctx: AgentContext) => ctx.scope === "organization" && ctx.subject.entitledModuleIds.includes("aggregator");
const canRead = (ctx: AgentContext) => entitled(ctx) && ctx.brands.some((b) => agentCan(ctx, "aggregator.read", b.id) || agentCan(ctx, "aggregator.write", b.id));
const canWrite = (ctx: AgentContext) => entitled(ctx) && ctx.brands.some((b) => agentCan(ctx, "aggregator.write", b.id));
const grokCollects = (engine: string) => engine === "GROKBOT" || engine === "BOTH";

/**
 * The agent's owner and what they may do: the agent never gets more than its owner. Admin (every feed) and write
 * need both the owner's permission and the agent's own.
 */
async function owner(ctx: AgentContext) {
  const user = await rawPrisma().user.findFirst({ where: { id: ctx.agent.ownerUserId }, select: { id: true, email: true } });
  const subject = user ? await loadAccessSubject(ctx.organization.id, user.id, moduleRegistry.permissionModules()) : null;
  if (!user || !subject) throw new ToolError("This agent's owner is no longer a member.");
  const both = (permission: string) => ctx.brands.some((b) => agentCan(ctx, permission, b.id) && can(subject, permission, { organizationId: ctx.organization.id, brandId: b.id }));
  return { id: user.id, email: user.email, isAdmin: both("settings.manage"), canWrite: both("aggregator.write") };
}

const FEED_FIELDS = { id: true, name: true, topic: true, ownerId: true, visibility: true, engine: true, status: true, frequency: true, endsAt: true, brief: true, shares: { select: { email: true, permission: true } } } as const;

async function feedWithAccess(ctx: AgentContext, feedId: string) {
  const person = await owner(ctx);
  const feed = await tenantDb(ctx.organization.id).aggregatorFeed.findFirst({ where: { id: feedId, deletedAt: null }, select: FEED_FIELDS });
  if (!feed) throw new ToolError("No feed with that id. Call list_aggregator_feeds.");
  const access: FeedAccess = feedAccess({ ownerId: feed.ownerId, visibility: feed.visibility, viewerId: person.id, viewerEmail: person.email, isAdmin: person.isAdmin, canWrite: person.canWrite, shares: feed.shares });
  if (access === "none") throw new ToolError("That feed is not shared with this agent's owner.");
  return { feed, access, person };
}

function writableFeed(found: Awaited<ReturnType<typeof feedWithAccess>>) {
  if (!canEditFeed(found.access)) throw new ToolError("This agent's owner can view this feed but not add to it.");
  if (!grokCollects(found.feed.engine)) throw new ToolError(`"${found.feed.name}" is set to PubCommand only. Its owner can set Who collects to GrokBot in the feed's Settings.`);
  if (found.feed.status !== "ACTIVE") throw new ToolError(`"${found.feed.name}" is ${found.feed.status === "PAUSED" ? "paused" : "ended"}.`);
}

const feedArg = { feed_id: { type: "string", description: "From list_aggregator_feeds." } };

export const AGGREGATOR_TOOLS: Tool[] = [
  {
    name: "list_aggregator_feeds",
    title: "List Content Aggregator feeds",
    description: "The Content Aggregator feeds this agent's owner can see, with their topic and whether GrokBot collects for them (grokbot_collects).",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    effect: "read",
    area: "aggregator",
    available: canRead,
    run: async (ctx) => {
      const person = await owner(ctx);
      const email = person.email.trim().toLowerCase();
      const isAdmin = person.isAdmin;
      const rows = await tenantDb(ctx.organization.id).aggregatorFeed.findMany({
        where: { deletedAt: null, ...(isAdmin ? {} : { OR: [{ ownerId: person.id }, { visibility: "ORG" }, { shares: { some: { email } } }] }) },
        orderBy: { updatedAt: "desc" },
        take: 100,
        select: { ...FEED_FIELDS, _count: { select: { articles: true } } },
      });
      return {
        data: {
          feeds: rows.map((feed) => ({
            id: feed.id,
            name: feed.name,
            topic: feed.topic,
            status: feed.status,
            grokbot_collects: grokCollects(feed.engine),
            can_add: canEditFeed(feedAccess({ ownerId: feed.ownerId, visibility: feed.visibility, viewerId: person.id, viewerEmail: person.email, isAdmin, canWrite: person.canWrite, shares: feed.shares })),
            articles: feed._count.articles,
            ends_at: feed.endsAt?.toISOString().slice(0, 10) ?? null,
          })),
        },
      };
    },
  },
  {
    name: "get_aggregator_feed",
    title: "Read a Content Aggregator feed",
    description: "A feed's topic, search plan, tickers, data types, tracked sources and muted sources (never use a muted source).",
    inputSchema: { type: "object", properties: { ...feedArg }, required: ["feed_id"], additionalProperties: false },
    effect: "read",
    area: "aggregator",
    available: canRead,
    run: async (ctx, args) => {
      const { feed } = await feedWithAccess(ctx, uuid(args, "feed_id")!);
      const db = tenantDb(ctx.organization.id);
      const [types, links] = await Promise.all([
        db.aggregatorDataType.findMany({ where: { feedId: feed.id, mergedIntoId: null }, orderBy: { name: "asc" }, select: { name: true, description: true, enabled: true } }),
        db.aggregatorFeedSource.findMany({ where: { feedId: feed.id, state: { in: ["TRACKED", "MUTED"] } }, take: 200, select: { state: true, source: { select: { name: true, key: true, kind: true } } } }),
      ]);
      const plan = feedPlan(feed.brief, feed.topic);
      const label = (row: (typeof links)[number]) => (row.source.kind === "x_account" ? `@${row.source.key}` : row.source.key);
      return {
        data: {
          id: feed.id,
          name: feed.name,
          topic: feed.topic,
          status: feed.status,
          grokbot_collects: grokCollects(feed.engine),
          plan: { summary: plan.summary, searches: plan.queries, x_searches: plan.xQueries, tickers: plan.tickers, avoid: plan.avoidDomains },
          data_types: types.filter((t) => t.enabled).map((t) => t.name),
          tracked_sources: links.filter((l) => l.state === "TRACKED").map(label),
          muted_sources: links.filter((l) => l.state === "MUTED").map(label),
        },
        targetType: "aggregator_feed",
        targetId: feed.id,
      };
    },
  },
  {
    name: "search_aggregator_articles",
    title: "Search a feed's articles",
    description: "Articles already in a feed, newest first, matching words in the title or big idea, or a URL. Check before adding so the feed has no duplicates.",
    inputSchema: { type: "object", properties: { ...feedArg, query: { type: "string" }, url: { type: "string" }, limit: { type: "integer", minimum: 1, maximum: 50 } }, required: ["feed_id"], additionalProperties: false },
    effect: "read",
    area: "aggregator",
    available: canRead,
    run: async (ctx, args) => {
      const { feed } = await feedWithAccess(ctx, uuid(args, "feed_id")!);
      const q = str(args, "query", 200)?.trim();
      const url = str(args, "url", 2000)?.trim();
      const normalized = url ? normalizeArticleUrl(url) : null;
      const rows = await tenantDb(ctx.organization.id).aggregatorArticle.findMany({
        where: { feedId: feed.id, ...(normalized ? { url: normalized } : {}), ...(q ? { OR: [{ title: { contains: q, mode: "insensitive" } }, { bigIdea: { contains: q, mode: "insensitive" } }] } : {}) },
        orderBy: { createdAt: "desc" },
        take: limit(args),
        select: { id: true, title: true, url: true, bigIdea: true, tickers: true, detectedVia: true, createdAt: true, status: true },
      });
      return { data: { articles: rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })) } };
    },
  },
  {
    name: "add_aggregator_article",
    title: "Add an article to a feed",
    description:
      "Add one article to a feed whose Who collects includes GrokBot. Give the url; give text too when the page needs a login or blocks readers. PubCommand reads it (big idea, tickers, data types, charts). Duplicates and muted sources are skipped and said so.",
    inputSchema: {
      type: "object",
      properties: { ...feedArg, url: { type: "string" }, text: { type: "string", description: "The article text, when the page cannot be read." }, title: { type: "string" } },
      required: ["feed_id"],
      additionalProperties: false,
    },
    effect: "write",
    area: "aggregator",
    permission: "aggregator.write",
    available: canWrite,
    run: async (ctx, args) => {
      const found = await feedWithAccess(ctx, uuid(args, "feed_id")!);
      writableFeed(found);
      const url = str(args, "url", 2000)?.trim() || null;
      const text = str(args, "text", 300_000) ?? null;
      if (!url && (text ?? "").trim().length < 80) throw new ToolError("Give the url, or the article text (at least a few sentences).");
      const full = await tenantDb(ctx.organization.id).aggregatorFeed.findFirst({ where: { id: found.feed.id } });
      if (!full) throw new ToolError("That feed no longer exists.");
      const result = await ingestArticle({ organizationId: ctx.organization.id, feed: full, url, text, title: str(args, "title", 300) ?? null, detectedVia: "grokbot", addedById: ctx.agent.userId });
      if (result.articleId && result.status === "added") {
        await appendOrgAudit(ctx.organization.id, { actorId: ctx.agent.userId, action: "aggregator.article.added", targetType: "aggregator_article", targetId: result.articleId, metadata: { via: "grokbot", feedId: full.id } });
      }
      return { data: { status: result.status, article_id: result.articleId ?? null, reason: result.reason ?? null }, ...(result.articleId ? { targetType: "aggregator_article", targetId: result.articleId } : {}) };
    },
  },
  {
    name: "add_aggregator_source",
    title: "Track a source in a feed",
    description: "Track a website (example.com) or X account (@handle) in a feed so it is checked on every run. A muted source stays muted.",
    inputSchema: { type: "object", properties: { ...feedArg, source: { type: "string", description: "A domain or @handle." } }, required: ["feed_id", "source"], additionalProperties: false },
    effect: "write",
    area: "aggregator",
    permission: "aggregator.write",
    available: canWrite,
    run: async (ctx, args) => {
      const found = await feedWithAccess(ctx, uuid(args, "feed_id")!);
      writableFeed(found);
      const key = parseSourceInput(str(args, "source", 300) ?? "");
      if (!key) throw new ToolError("source must be a website (example.com) or an X account (@name).");
      const db = tenantDb(ctx.organization.id);
      let source = await db.aggregatorSource.findFirst({ where: { kind: key.kind, key: key.key } });
      if (!source) {
        source = await db.aggregatorSource
          .create({ data: { organizationId: ctx.organization.id, kind: key.kind, key: key.key, name: sourceLabel(key), homepage: key.kind === "site" ? `https://${key.key}/` : `https://x.com/${key.key}`, discoveredBy: "grokbot", createdById: ctx.agent.userId } })
          .catch(() => db.aggregatorSource.findFirst({ where: { kind: key.kind, key: key.key } }));
      }
      if (!source) throw new ToolError("The source could not be saved. Try again.");
      const link = await db.aggregatorFeedSource.findFirst({ where: { feedId: found.feed.id, sourceId: source.id }, select: { id: true, state: true } });
      if (link?.state === "MUTED") return { data: { status: "muted", note: "This source is muted in the feed. Only a person can unmute it." } };
      if (link) await db.aggregatorFeedSource.updateMany({ where: { id: link.id }, data: { state: "TRACKED" } });
      else await db.aggregatorFeedSource.create({ data: { organizationId: ctx.organization.id, feedId: found.feed.id, sourceId: source.id, state: "TRACKED" } });
      await appendOrgAudit(ctx.organization.id, { actorId: ctx.agent.userId, action: "aggregator.source.tracked", targetType: "aggregator_source", targetId: source.id, metadata: { via: "grokbot", feedId: found.feed.id } });
      return { data: { status: "tracked", source: source.name }, targetType: "aggregator_source", targetId: source.id };
    },
  },
];
