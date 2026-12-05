import { tenantDb } from "@pubcommand/db";
import { easternDay } from "../../../../../modules/aggregator/feed";
import type { AggregatorViewer, LoadedFeed } from "./context";

/** Page queries for the Content Aggregator. Every one is scoped to the feed the caller already checked with feedFor(). */

const UUID = /^[0-9a-f-]{36}$/i;

export async function memberNames(organizationId: string, userIds: string[]): Promise<Map<string, string>> {
  const ids = [...new Set(userIds.filter(Boolean))];
  if (!ids.length) return new Map();
  const rows = await tenantDb(organizationId).membership.findMany({ where: { userId: { in: ids } }, select: { userId: true, user: { select: { name: true, email: true } } } });
  return new Map(rows.map((row) => [row.userId, row.user.name || row.user.email]));
}

/** "New today" per feed for the list page (articles added since midnight Eastern). */
export async function newTodayCounts(organizationId: string, feedIds: string[]): Promise<Map<string, number>> {
  if (!feedIds.length) return new Map();
  const since = new Date(Date.now() - 24 * 3600_000);
  const rows = await tenantDb(organizationId).aggregatorArticle.findMany({ where: { feedId: { in: feedIds }, status: "READY", createdAt: { gte: since } }, select: { feedId: true } });
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(row.feedId, (counts.get(row.feedId) ?? 0) + 1);
  return counts;
}

export const ARTICLE_CARD_SELECT = {
  id: true,
  url: true,
  title: true,
  bigIdea: true,
  detectedVia: true,
  tickers: true,
  status: true,
  error: true,
  publishedAt: true,
  createdAt: true,
  source: { select: { id: true, name: true, key: true, kind: true } },
  types: { select: { dataTypeId: true } },
  assets: { select: { id: true }, take: 1 },
} as const;

/** The Articles tab: the day's summary, data types with counts, and the newest cards (optionally one type or ticker). */
export async function articlesTab(viewer: AggregatorViewer, feed: LoadedFeed, filter: { type?: string; ticker?: string; q?: string; take?: number }) {
  const db = tenantDb(viewer.organizationId);
  const type = filter.type && UUID.test(filter.type) ? filter.type : null;
  const ticker = filter.ticker && /^[A-Z.]{1,8}$/.test(filter.ticker) ? filter.ticker : null;
  const q = (filter.q ?? "").trim().slice(0, 100);
  const types = await db.aggregatorDataType.findMany({ where: { feedId: feed.id, mergedIntoId: null }, orderBy: { name: "asc" }, select: { id: true, name: true, enabled: true, _count: { select: { articles: true } } } });
  const disabled = types.filter((t) => !t.enabled).map((t) => t.id);
  const where = {
    feedId: feed.id,
    status: { in: ["READY", "QUEUED", "FAILED"] },
    ...(type ? { types: { some: { dataTypeId: type } } } : disabled.length ? { NOT: { types: { some: { dataTypeId: { in: disabled } } } } } : {}),
    ...(ticker ? { tickers: { has: ticker } } : {}),
    ...(q ? { OR: [{ title: { contains: q, mode: "insensitive" as const } }, { bigIdea: { contains: q, mode: "insensitive" as const } }] } : {}),
  };
  const [articles, total, digest] = await Promise.all([
    db.aggregatorArticle.findMany({ where, orderBy: [{ createdAt: "desc" }], take: Math.min(200, filter.take ?? 60), select: ARTICLE_CARD_SELECT }),
    db.aggregatorArticle.count({ where }),
    db.aggregatorDigest.findFirst({ where: { feedId: feed.id }, orderBy: { day: "desc" }, select: { day: true, summary: true } }),
  ]);
  return { types, articles, total, digest, today: easternDay(new Date()).day };
}

/** One article for the reader panel, with its charts' ids (bytes come from the image route). */
export async function articleDetail(viewer: AggregatorViewer, feed: LoadedFeed, articleId: string) {
  if (!UUID.test(articleId)) return null;
  return tenantDb(viewer.organizationId).aggregatorArticle.findFirst({
    where: { id: articleId, feedId: feed.id },
    select: {
      ...ARTICLE_CARD_SELECT,
      summary: true,
      fullText: true,
      author: true,
      readVia: true,
      types: { select: { dataType: { select: { id: true, name: true } } } },
      assets: { select: { id: true, kind: true, caption: true, description: true, originalUrl: true } },
    },
  });
}

export async function chartsTab(viewer: AggregatorViewer, feed: LoadedFeed) {
  return tenantDb(viewer.organizationId).aggregatorAsset.findMany({
    where: { feedId: feed.id },
    orderBy: { createdAt: "desc" },
    take: 120,
    select: { id: true, kind: true, caption: true, description: true, tickers: true, createdAt: true, article: { select: { id: true, title: true } } },
  });
}

export async function sourcesTab(viewer: AggregatorViewer, feed: LoadedFeed) {
  const db = tenantDb(viewer.organizationId);
  const [links, types] = await Promise.all([
    db.aggregatorFeedSource.findMany({
      where: { feedId: feed.id },
      orderBy: [{ articleCount: "desc" }, { createdAt: "asc" }],
      take: 300,
      select: { id: true, state: true, learnVoice: true, articleCount: true, mutedAt: true, source: { select: { id: true, name: true, key: true, kind: true, homepage: true, discoveredBy: true, loginId: true } } },
    }),
    db.aggregatorDataType.findMany({ where: { feedId: feed.id, mergedIntoId: null }, orderBy: { name: "asc" }, select: { id: true, name: true, description: true, enabled: true, origin: true, _count: { select: { articles: true } } } }),
  ]);
  return { links, types };
}

export async function digestsTab(viewer: AggregatorViewer, feed: LoadedFeed) {
  return tenantDb(viewer.organizationId).aggregatorDigest.findMany({ where: { feedId: feed.id }, orderBy: { day: "desc" }, take: 60, select: { id: true, day: true, summary: true, articleIds: true } });
}

export async function runsTab(viewer: AggregatorViewer, feed: LoadedFeed) {
  return tenantDb(viewer.organizationId).aggregatorRun.findMany({ where: { feedId: feed.id }, orderBy: { startedAt: "desc" }, take: 50 });
}

/** Research Extractor projects the person can add sources to (their own and those shared with edit), for "Send to Research Extractor". */
export async function researchTargets(viewer: AggregatorViewer): Promise<{ id: string; name: string; kind: string }[]> {
  if (!viewer.canResearchWrite) return [];
  const email = viewer.email.trim().toLowerCase();
  return tenantDb(viewer.organizationId).researchProject.findMany({
    where: { brandId: viewer.brandId, deletedAt: null, OR: [{ ownerId: viewer.userId }, { shares: { some: { email, permission: "edit" } } }] },
    orderBy: { updatedAt: "desc" },
    take: 50,
    select: { id: true, name: true, kind: true },
  });
}

/** Organization settings page: the settings row and the person's logins (admins see every login). Never the secrets. */
export async function settingsPage(viewer: AggregatorViewer) {
  const db = tenantDb(viewer.organizationId);
  const [settings, logins] = await Promise.all([
    db.aggregatorSettings.findFirst({ where: { organizationId: viewer.organizationId } }),
    db.aggregatorLogin.findMany({
      where: viewer.isAdmin ? {} : { OR: [{ ownerId: viewer.userId }, { sharedWithOrg: true }] },
      orderBy: { domain: "asc" },
      select: { id: true, ownerId: true, domain: true, method: true, hint: true, sharedWithOrg: true, lastOkAt: true, lastError: true, _count: { select: { sources: true } } },
    }),
  ]);
  const monthStart = new Date();
  monthStart.setUTCDate(1);
  monthStart.setUTCHours(0, 0, 0, 0);
  const [usedThisMonth, grokFeeds] = await Promise.all([
    db.aggregatorArticle.count({ where: { createdAt: { gte: monthStart }, detectedVia: { notIn: ["manual", "grokbot"] } } }),
    db.aggregatorFeed.count({ where: { deletedAt: null, engine: { in: ["GROKBOT", "BOTH"] } } }),
  ]);
  // GrokBot setup opens by itself only when the organization uses GrokBot (most feeds are PubCommand only).
  const grokInUse = grokFeeds > 0 || (settings?.defaultEngine ?? "PUBCOMMAND") !== "PUBCOMMAND";
  return { settings, logins, usedThisMonth, grokInUse };
}
