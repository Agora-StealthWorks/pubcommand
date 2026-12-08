import { rawPrisma, tenantDb, withOrgContext } from "@pubcommand/db";
import { EMPTY_STATS, postStats, ratio, type ClickAgg, type LinkAgg, type PostStats, type ViewAgg } from "../../../../../modules/miniblog/stats";
import { READ_TO_END_PCT, trafficTables, type TrafficAgg, type TrafficClickAgg, type TrafficTable } from "../../../../../modules/miniblog/engagement";
import { loadFunnelsSettings } from "../funnels/tracking-data";

/**
 * The Mini-Blog stat engine (the T-Letter site's, on PubCommand's tables):
 * views and unique views per post, clicks, unique clickers, CTR and per-link
 * clicks typed Ad / CTA / Content. Counted in SQL inside the org's RLS context.
 */

/**
 * Reset stats (`text_posts.stats_reset_at`): a view or click from before its post's reset
 * is left out everywhere stats are shown. The rows are kept, so a reset can be undone.
 * `t` is the text_views / text_link_clicks alias. Rows with no post (home page) always count.
 */
export const SINCE_RESET = `NOT EXISTS (SELECT 1 FROM text_posts rp WHERE rp.id = t.post_id AND rp.stats_reset_at IS NOT NULL AND t.created_at < rp.stats_reset_at)`;

const UNIQUE = `COUNT(DISTINCT visitor_id) FILTER (WHERE visitor_id IS NOT NULL) + COUNT(*) FILTER (WHERE visitor_id IS NULL)`;

type Num = number | bigint | string;
const n = (value: Num | null | undefined) => Number(value ?? 0);

/** Stats for these posts (one organization). */
export async function loadPostStats(organizationId: string, postIds: string[]): Promise<Map<string, PostStats>> {
  if (!postIds.length) return new Map();
  const [views, clicks, linkClicks] = await withOrgContext(rawPrisma(), organizationId, async (tx) =>
    Promise.all([
      tx.$queryRawUnsafe<{ post_id: string; views: Num; uniq: Num; timed: Num; active_total: Num; scrolled: Num; read_end: Num }[]>(
        `SELECT post_id, COUNT(*) AS views, ${UNIQUE} AS uniq,
                COUNT(*) FILTER (WHERE active_ms > 0) AS timed,
                COALESCE(SUM(active_ms) FILTER (WHERE active_ms > 0), 0) AS active_total,
                COUNT(*) FILTER (WHERE scroll_pct IS NOT NULL) AS scrolled,
                COUNT(*) FILTER (WHERE scroll_pct >= ${READ_TO_END_PCT}) AS read_end
         FROM text_views t WHERE organization_id = $1::uuid AND post_id = ANY($2::uuid[]) AND ${SINCE_RESET} GROUP BY post_id`,
        organizationId,
        postIds,
      ),
      tx.$queryRawUnsafe<{ post_id: string; clicks: Num; uniq: Num; flagged: Num }[]>(
        `SELECT post_id, COUNT(*) FILTER (WHERE bot_reason IS NULL) AS clicks,
                COUNT(DISTINCT visitor_id) FILTER (WHERE bot_reason IS NULL AND visitor_id IS NOT NULL) + COUNT(*) FILTER (WHERE bot_reason IS NULL AND visitor_id IS NULL) AS uniq,
                COUNT(*) FILTER (WHERE bot_reason IS NOT NULL) AS flagged
         FROM text_link_clicks t WHERE organization_id = $1::uuid AND post_id = ANY($2::uuid[]) AND ${SINCE_RESET} GROUP BY post_id`,
        organizationId,
        postIds,
      ),
      tx.$queryRawUnsafe<{ link_id: string; clicks: Num; uniq: Num }[]>(
        `SELECT link_id, COUNT(*) AS clicks, ${UNIQUE} AS uniq FROM text_link_clicks t WHERE organization_id = $1::uuid AND post_id = ANY($2::uuid[]) AND bot_reason IS NULL AND ${SINCE_RESET} GROUP BY link_id`,
        organizationId,
        postIds,
      ),
    ]),
  );
  const links = await tenantDb(organizationId).textLink.findMany({ where: { postId: { in: postIds } }, orderBy: { createdAt: "asc" }, select: { id: true, postId: true, url: true, label: true, kind: true } });
  return postStats(
    postIds,
    views.map((row): ViewAgg => ({ postId: row.post_id, views: n(row.views), unique: n(row.uniq), timed: n(row.timed), activeMsTotal: n(row.active_total), scrolled: n(row.scrolled), readToEnd: n(row.read_end) })),
    clicks.map((row): ClickAgg => ({ postId: row.post_id, clicks: n(row.clicks), unique: n(row.uniq), flagged: n(row.flagged) })),
    linkClicks.map((row): LinkAgg => ({ linkId: row.link_id, clicks: n(row.clicks), unique: n(row.uniq) })),
    links,
  );
}

export async function loadOnePostStats(organizationId: string, postId: string): Promise<PostStats> {
  return (await loadPostStats(organizationId, [postId])).get(postId) ?? EMPTY_STATS;
}

/**
 * Where one post's readers came from: a table per tracked URL parameter (the
 * organization's list, utm_* by default, plus any other key a row carries), then
 * referrer and device. Each value has views, unique views, clicks, unique clickers
 * and CTR. Clicks carry the parameters the visitor arrived with.
 */
export async function loadPostTraffic(organizationId: string, postId: string): Promise<{ tables: TrafficTable[]; trackedParams: string[] }> {
  const { trackedParams } = await loadFunnelsSettings(organizationId);
  const [viewParams, clickParams, viewOther, clickOther] = await withOrgContext(rawPrisma(), organizationId, async (tx) =>
    Promise.all([
      tx.$queryRawUnsafe<{ k: string; v: string; views: Num; uniq: Num }[]>(
        `SELECT p.key AS k, p.value AS v, COUNT(*) AS views, ${UNIQUE} AS uniq
         FROM text_views t, jsonb_each_text(CASE WHEN jsonb_typeof(t.params) = 'object' THEN t.params ELSE '{}'::jsonb END) p
         WHERE t.organization_id = $1::uuid AND t.post_id = $2::uuid AND ${SINCE_RESET} GROUP BY 1, 2`,
        organizationId,
        postId,
      ),
      tx.$queryRawUnsafe<{ k: string; v: string; clicks: Num; uniq: Num }[]>(
        `SELECT p.key AS k, p.value AS v, COUNT(*) AS clicks, ${UNIQUE} AS uniq
         FROM text_link_clicks t, jsonb_each_text(CASE WHEN jsonb_typeof(t.params) = 'object' THEN t.params ELSE '{}'::jsonb END) p
         WHERE t.organization_id = $1::uuid AND t.post_id = $2::uuid AND t.bot_reason IS NULL AND ${SINCE_RESET} GROUP BY 1, 2`,
        organizationId,
        postId,
      ),
      tx.$queryRawUnsafe<{ d: string; v: string | null; views: Num; uniq: Num }[]>(
        `SELECT 'referrer' AS d, referrer_host AS v, COUNT(*) AS views, ${UNIQUE} AS uniq FROM text_views t WHERE organization_id = $1::uuid AND post_id = $2::uuid AND ${SINCE_RESET} GROUP BY 2
         UNION ALL
         SELECT 'device' AS d, device AS v, COUNT(*) AS views, ${UNIQUE} AS uniq FROM text_views t WHERE organization_id = $1::uuid AND post_id = $2::uuid AND ${SINCE_RESET} GROUP BY 2
         UNION ALL
         SELECT 'total' AS d, NULL AS v, COUNT(*) AS views, ${UNIQUE} AS uniq FROM text_views t WHERE organization_id = $1::uuid AND post_id = $2::uuid AND ${SINCE_RESET}`,
        organizationId,
        postId,
      ),
      tx.$queryRawUnsafe<{ clicks: Num; uniq: Num }[]>(
        `SELECT COUNT(*) AS clicks, ${UNIQUE} AS uniq FROM text_link_clicks t WHERE organization_id = $1::uuid AND post_id = $2::uuid AND bot_reason IS NULL AND ${SINCE_RESET}`,
        organizationId,
        postId,
      ),
    ]),
  );
  const keys = [...trackedParams];
  for (const row of [...viewParams, ...clickParams]) if (!keys.includes(row.k)) keys.push(row.k);
  const total = viewOther.find((row) => row.d === "total");
  const views: TrafficAgg[] = viewParams.map((row) => ({ dimension: row.k, value: row.v, views: n(row.views), unique: n(row.uniq) }));
  const clicks: TrafficClickAgg[] = clickParams.map((row) => ({ dimension: row.k, value: row.v, clicks: n(row.clicks), unique: n(row.uniq) }));
  // Views and clicks without a value for a key count under "(none)", so each table adds up to the post's total.
  // (Unique counts are per value, so "(none)" unique is an estimate: total unique minus the tagged ones, never below 0.)
  for (const key of keys) {
    const tagged = views.filter((row) => row.dimension === key);
    const taggedClicks = clicks.filter((row) => row.dimension === key);
    const restViews = n(total?.views) - tagged.reduce((sum, row) => sum + row.views, 0);
    const restClicks = n(clickOther[0]?.clicks) - taggedClicks.reduce((sum, row) => sum + row.clicks, 0);
    if (restViews > 0) views.push({ dimension: key, value: null, views: restViews, unique: Math.max(0, n(total?.uniq) - tagged.reduce((sum, row) => sum + row.unique, 0)) });
    if (restClicks > 0) clicks.push({ dimension: key, value: null, clicks: restClicks, unique: Math.max(0, n(clickOther[0]?.uniq) - taggedClicks.reduce((sum, row) => sum + row.unique, 0)) });
  }
  for (const row of viewOther) if (row.d !== "total") views.push({ dimension: row.d, value: row.v, views: n(row.views), unique: n(row.uniq) });
  return { tables: trafficTables([...keys, "referrer", "device"], views, clicks), trackedParams };
}

export type SiteTotals = { views: number; uniqueViews: number; clicks: number; uniqueClickers: number; ctr: number | null; subscribers: number; avgActiveMs: number | null };

/** Whole-Mini-Blog totals: every page view (home, posts, subscribe page) and every people click. */
export async function loadSiteTotals(organizationId: string, siteId: string): Promise<SiteTotals> {
  const [views, clicks] = await withOrgContext(rawPrisma(), organizationId, async (tx) =>
    Promise.all([
      tx.$queryRawUnsafe<{ views: Num; uniq: Num; avg_ms: Num | null }[]>(
        `SELECT COUNT(*) AS views, ${UNIQUE} AS uniq, ROUND(AVG(active_ms) FILTER (WHERE active_ms > 0)) AS avg_ms FROM text_views t WHERE organization_id = $1::uuid AND site_id = $2::uuid AND ${SINCE_RESET}`,
        organizationId,
        siteId,
      ),
      tx.$queryRawUnsafe<{ clicks: Num; uniq: Num }[]>(`SELECT COUNT(*) AS clicks, ${UNIQUE} AS uniq FROM text_link_clicks t WHERE organization_id = $1::uuid AND site_id = $2::uuid AND bot_reason IS NULL AND ${SINCE_RESET}`, organizationId, siteId),
    ]),
  );
  const subscribers = await tenantDb(organizationId).textOptin.count({ where: { siteId } });
  const uniqueViews = n(views[0]?.uniq);
  const uniqueClickers = n(clicks[0]?.uniq);
  const avg = views[0]?.avg_ms;
  return { views: n(views[0]?.views), uniqueViews, clicks: n(clicks[0]?.clicks), uniqueClickers, ctr: ratio(uniqueClickers, uniqueViews), subscribers, avgActiveMs: avg == null ? null : n(avg) };
}

/** Calendar issue id → the stats of the Mini-Blog post that created it. */
export async function statsForCalendarIssues(organizationId: string, issueIds: string[]): Promise<Map<string, PostStats & { postId: string; siteId: string; siteName: string }>> {
  if (!issueIds.length) return new Map();
  const db = tenantDb(organizationId);
  const posts = await db.textPost.findMany({ where: { calendarIssueId: { in: issueIds }, deletedAt: null }, select: { id: true, calendarIssueId: true, siteId: true } });
  if (!posts.length) return new Map();
  const [stats, sites] = await Promise.all([
    loadPostStats(
      organizationId,
      posts.map((post) => post.id),
    ),
    db.textSite.findMany({ where: { id: { in: [...new Set(posts.map((post) => post.siteId))] } }, select: { id: true, name: true } }),
  ]);
  const siteName = new Map(sites.map((site) => [site.id, site.name]));
  return new Map(posts.map((post) => [post.calendarIssueId!, { ...(stats.get(post.id) ?? EMPTY_STATS), postId: post.id, siteId: post.siteId, siteName: siteName.get(post.siteId) ?? "Mini-Blog" }]));
}
