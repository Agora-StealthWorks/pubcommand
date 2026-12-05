import { can } from "@pubcommand/core";
import { tenantDb } from "@pubcommand/db";
import { getOrgContext } from "@/lib/org";
import { currentRequest } from "@/lib/request";
import { canEditFeed, canManageFeed, canViewFeed, feedAccess, type FeedAccess } from "../../../../../modules/aggregator/feed";

export type AggregatorViewer = {
  organizationId: string;
  brandId: string;
  brandName: string;
  userId: string;
  actorId: string;
  email: string;
  /** Organization admin (settings.manage): sees and manages every feed and every shared login. */
  isAdmin: boolean;
  canWrite: boolean;
  /** May open Research Extractor (to send articles there). */
  canResearch: boolean;
  canResearchWrite: boolean;
  origin: string;
  slug: string;
};

export type AggregatorContext = { ok: true; viewer: AggregatorViewer } | { ok: false; error: string; status: 403 | 404 };

/**
 * Every page, action and route starts here: the organization must be entitled to `aggregator`, the viewer needs
 * aggregator.read (aggregator.write to change anything), and there must be a current brand.
 */
export async function aggregatorContext(slug?: string): Promise<AggregatorContext> {
  const request = await currentRequest();
  if (request.site.kind !== "org") return { ok: false, error: "Open the Content Aggregator from your organization.", status: 404 };
  const ctx = await getOrgContext(slug ?? request.site.slug);
  if (ctx.kind !== "ok") return { ok: false, error: "You are not signed in to this organization.", status: 404 };
  if (!ctx.subject.entitledModuleIds.includes("aggregator")) return { ok: false, error: "The Content Aggregator is turned off for this organization.", status: 403 };
  if (!can(ctx.subject, "aggregator.read", ctx.scope)) return { ok: false, error: "You do not have access to the Content Aggregator.", status: 403 };
  if (!ctx.brand) return { ok: false, error: "Add a brand in Settings first.", status: 403 };
  const membership = await tenantDb(ctx.resolved.id).membership.findFirst({ where: { userId: ctx.effectiveUserId }, select: { user: { select: { email: true } } } });
  const research = ctx.subject.entitledModuleIds.includes("research") && can(ctx.subject, "research.read", ctx.scope);
  return {
    ok: true,
    viewer: {
      organizationId: ctx.resolved.id,
      brandId: ctx.brand.id,
      brandName: ctx.brand.name,
      userId: ctx.effectiveUserId,
      actorId: ctx.auth.user.id,
      email: membership?.user.email ?? ctx.auth.user.email,
      isAdmin: can(ctx.subject, "settings.manage", ctx.scope),
      canWrite: can(ctx.subject, "aggregator.write", ctx.scope),
      canResearch: research,
      canResearchWrite: research && can(ctx.subject, "research.write", ctx.scope),
      origin: request.origin,
      slug: request.site.slug,
    },
  };
}

const FEED_SELECT = {
  id: true,
  organizationId: true,
  brandId: true,
  ownerId: true,
  name: true,
  topic: true,
  brief: true,
  visibility: true,
  frequency: true,
  nextRunAt: true,
  lastRunAt: true,
  endsAt: true,
  scanX: true,
  collectCharts: true,
  engine: true,
  status: true,
  digestHour: true,
  historyStatus: true,
  historyFrom: true,
  historyCursor: true,
  historyError: true,
  createdAt: true,
  updatedAt: true,
  shares: { select: { id: true, email: true, permission: true } },
} as const;

export type LoadedFeed = NonNullable<Awaited<ReturnType<typeof loadFeedRow>>>;

async function loadFeedRow(organizationId: string, feedId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(feedId)) return null;
  return tenantDb(organizationId).aggregatorFeed.findFirst({ where: { id: feedId, deletedAt: null }, select: FEED_SELECT });
}

/** A feed with the viewer's access, or null when they may not see it. */
export async function feedFor(viewer: AggregatorViewer, feedId: string): Promise<{ feed: LoadedFeed; access: FeedAccess } | null> {
  const feed = await loadFeedRow(viewer.organizationId, feedId);
  if (!feed) return null;
  const access = feedAccess({ ownerId: feed.ownerId, visibility: feed.visibility, viewerId: viewer.userId, viewerEmail: viewer.email, isAdmin: viewer.isAdmin, canWrite: viewer.canWrite, shares: feed.shares });
  return canViewFeed(access) ? { feed, access } : null;
}

/** Feeds the viewer can see in this organization, newest first. */
export async function visibleFeeds(viewer: AggregatorViewer) {
  const email = viewer.email.trim().toLowerCase();
  const rows = await tenantDb(viewer.organizationId).aggregatorFeed.findMany({
    where: {
      deletedAt: null,
      ...(viewer.isAdmin ? {} : { OR: [{ ownerId: viewer.userId }, { visibility: "ORG" }, { shares: { some: { email } } }] }),
    },
    select: { ...FEED_SELECT, _count: { select: { articles: true } } },
    orderBy: { updatedAt: "desc" },
    take: 200,
  });
  return rows.map((feed) => ({ feed, access: feedAccess({ ownerId: feed.ownerId, visibility: feed.visibility, viewerId: viewer.userId, viewerEmail: viewer.email, isAdmin: viewer.isAdmin, canWrite: viewer.canWrite, shares: feed.shares }) }));
}

export { canEditFeed, canManageFeed, canViewFeed };
