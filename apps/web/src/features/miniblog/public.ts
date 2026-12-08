import { can } from "@pubcommand/core";
import { organizationHasModule, rawPrisma, resolveOrgBySlug, tenantDb, withOrgContext } from "@pubcommand/db";
import { createHash, randomUUID } from "node:crypto";
import { headers } from "next/headers";
import { getOrgContext } from "@/lib/org";
import { currentRequest } from "@/lib/request";
import { publicBaseFor } from "../../../../../modules/miniblog/paths";
import { requestHasPreviewToken } from "@/lib/preview-token";
import { isVisitorId } from "../../../../../modules/miniblog/stats";
import { LINK_ID_RE } from "../../../../../modules/miniblog/links";
import { adZoneLabel, adZoneUrl, cleanReferrerHost, parseBeacon, type AdZoneSlot } from "../../../../../modules/miniblog/engagement";
import { parseAdChoice, parseAdCodes } from "../../../../../modules/miniblog/ads";
import { attributedParams, cleanStoredParams, compactForCookie, pickTrackedParams, type TrackedParams } from "../../../../../modules/funnels/tracking";
import { classifyTraffic, clientIpOf, deviceOf } from "../../../../../modules/funnels/traffic";
import { loadFunnelsSettings } from "../funnels/tracking-data";
import { orgTimezone, type SiteRow } from "./data";

/** Is this request for the org the URL names? (Custom-domain requests resolve to their org.) */
export async function publicSiteMatches(orgSlug: string): Promise<boolean> {
  const request = await currentRequest();
  return request.site.kind === "org" && request.site.slug === orgSlug;
}

/** The link prefix for a public page: `/b/<site>`, `/t/<site>`, or "" on a custom domain. */
export async function publicBase(siteSlug: string): Promise<string> {
  const { pathname } = await currentRequest();
  return publicBaseFor(pathname, siteSlug);
}

async function moduleEnabled(organizationId: string): Promise<boolean> {
  // Plan, staff override, org switch, suspended/deleted: decided in one place.
  return organizationHasModule(organizationId, "miniblog");
}

/** A signed-in member who may see drafts (miniblog.read). */
async function previewer(orgSlug: string): Promise<boolean> {
  try {
    const ctx = await getOrgContext(orgSlug);
    return ctx.kind === "ok" && ctx.subject.entitledModuleIds.includes("miniblog") && can(ctx.subject, "miniblog.read", ctx.scope);
  } catch {
    return false;
  }
}

/** What a Mini-Blog preview token covers. */
export function previewScope(siteId: string): string {
  return `miniblog:${siteId}`;
}

export type LoadedSite = { organizationId: string; site: SiteRow; brandName: string; timeZone: string; preview: boolean; now: Date };

/**
 * The Mini-Blog for a public request. Previews (drafts, an offline Mini-Blog)
 * need a signed-in member with miniblog.read, or a signed preview link
 * (`pv`, see lib/preview-token.ts) for this Mini-Blog: that is what makes
 * Preview links work on a custom domain, where the sign-in cookie is not sent.
 * `assets`: logo and post images load even while the Mini-Blog is offline (an
 * <img> request carries no preview token).
 */
export async function loadPublicSite(orgSlug: string, siteSlug: string, options: { preview?: string; assets?: boolean } = {}): Promise<LoadedSite | null> {
  if (!/^[a-z0-9-]{1,63}$/.test(orgSlug) || !/^[a-z0-9-]{1,60}$/.test(siteSlug)) return null;
  const org = await resolveOrgBySlug(orgSlug);
  if (!org || org.suspendedAt || !(await moduleEnabled(org.id))) return null;
  const db = tenantDb(org.id);
  const site = await db.textSite.findFirst({ where: { slug: siteSlug, deletedAt: null } });
  if (!site) return null;
  const preview = options.preview === "1" || site.status !== "live" ? (await requestHasPreviewToken(org.id, previewScope(site.id))) || (await previewer(orgSlug)) : false;
  if (site.status !== "live" && !preview && !options.assets) return null;
  const [brand, timeZone] = await Promise.all([db.brand.findFirst({ where: { id: site.brandId }, select: { name: true } }), orgTimezone(org.id)]);
  return { organizationId: org.id, site, brandName: brand?.name ?? site.name, timeZone, preview, now: new Date() };
}

export function looksLikeBot(userAgent: string | null): boolean {
  return !userAgent || /bot|crawl|spider|slurp|preview|headless|monitor|curl|wget|python|axios/i.test(userAgent);
}

export type ViewExtras = { params?: TrackedParams; referrerHost?: string | null; device?: string | null };

/** Record a page view (not for previews or obvious bots). Soft-fails. */
export async function recordSiteView(loaded: LoadedSite, postId: string | null, visitorId: string | null = null, extras: ViewExtras = {}): Promise<void> {
  if (loaded.preview) return;
  if (looksLikeBot((await headers()).get("user-agent"))) return;
  await tenantDb(loaded.organizationId)
    .textView.create({
      data: {
        organizationId: loaded.organizationId,
        siteId: loaded.site.id,
        postId,
        visitorId,
        ...(extras.params ? { params: extras.params } : {}),
        referrerHost: extras.referrerHost ?? null,
        device: extras.device ?? null,
      },
    })
    .catch((error: unknown) => console.warn("[miniblog] view not recorded", error));
}

/**
 * The visitor's tracked URL parameters (utm_* and the organization's custom
 * ones, kept per visitor in the first-party `mb_prm` cookie, first or last touch
 * as set in Funnels → Settings). The pixel stores them on the view; the /go/
 * redirect and the ad-zone beacon store them on the click.
 */
export const PARAMS_COOKIE = "mb_prm";

export function storedParamsOf(request: Request): TrackedParams | undefined {
  const cookie = request.headers.get("cookie") ?? "";
  const raw = /(?:^|;\s*)mb_prm=([^;]+)/.exec(cookie)?.[1];
  if (!raw) return undefined;
  try {
    return cleanStoredParams(JSON.parse(Buffer.from(raw, "base64url").toString("utf8")));
  } catch {
    return undefined;
  }
}

export function paramsCookie(params: TrackedParams): string {
  return `${PARAMS_COOKIE}=${Buffer.from(JSON.stringify(params)).toString("base64url")}; Path=/; Max-Age=7776000; SameSite=Lax; HttpOnly; Secure`;
}

/**
 * The anonymous first-party visitor id (cookie `mb_vid`, the T-Letter `tl_vid`):
 * a random UUID, no personal data, used only to count unique views and clicks.
 * `fresh` is set when a new id was minted and must be set on the response.
 */
export const VISITOR_COOKIE = "mb_vid";

export function visitorOf(request: Request): { id: string; fresh: boolean } {
  const cookie = request.headers.get("cookie") ?? "";
  const value = /(?:^|;\s*)mb_vid=([^;]+)/.exec(cookie)?.[1];
  return isVisitorId(value) ? { id: value, fresh: false } : { id: randomUUID(), fresh: true };
}

export function visitorCookie(id: string): string {
  return `${VISITOR_COOKIE}=${id}; Path=/; Max-Age=31536000; SameSite=Lax; HttpOnly; Secure`;
}

const PIXEL = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");

/**
 * GET /b/<site>/px?p=<post id>[&ref=<referrer host>][&utm_source=…]: the
 * first-party view pixel (T-Letter's /api/px). The page's tracker adds the
 * referrer's host and the page address's own query (only the organization's
 * tracked keys are kept). Always answers with the 1×1 GIF, even when nothing is
 * recorded; never counts previews or obvious bots, and only counts posts of this Mini-Blog.
 */
export async function handlePixel(request: Request, orgSlug: string, siteSlug: string): Promise<Response> {
  const visitor = visitorOf(request);
  const response = new Response(PIXEL, { headers: { "content-type": "image/gif", "cache-control": "no-store, max-age=0", "content-length": String(PIXEL.length) } });
  if (visitor.fresh) response.headers.append("set-cookie", visitorCookie(visitor.id));
  try {
    if (!(await publicSiteMatches(orgSlug))) return response;
    const loaded = await loadPublicSite(orgSlug, siteSlug);
    if (!loaded || loaded.preview) return response;
    const query = new URL(request.url).searchParams;
    const wanted = query.get("p");
    let postId: string | null = null;
    if (wanted && LINK_ID_RE.test(wanted)) {
      const post = await tenantDb(loaded.organizationId).textPost.findFirst({ where: { id: wanted, siteId: loaded.site.id, deletedAt: null, status: "published", publishAt: { lte: loaded.now } }, select: { id: true } });
      if (!post) return response;
      postId = post.id;
    }
    const settings = await loadFunnelsSettings(loaded.organizationId);
    const stored = storedParamsOf(request);
    const params = attributedParams(stored, pickTrackedParams(query, settings.trackedParams), settings.trackedParams, settings.attribution);
    const keep = compactForCookie(params);
    if (keep && JSON.stringify(keep) !== JSON.stringify(stored ?? null)) response.headers.append("set-cookie", paramsCookie(keep));
    const ownHost = (request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "").split(",")[0]!.trim();
    await recordSiteView(loaded, postId, visitor.id, {
      params,
      referrerHost: cleanReferrerHost(query.get("ref"), ownHost),
      device: deviceOf(request.headers.get("user-agent"), request.headers.get("sec-ch-ua-mobile")),
    });
  } catch (error) {
    console.warn("[miniblog] pixel not recorded", error);
  }
  return response;
}

const NO_CONTENT = () => new Response(null, { status: 204, headers: { "cache-control": "no-store" } });

/**
 * POST /b/<site>/px with `{ p, ms, s }` or `{ p, z }` (navigator.sendBeacon, see
 * modules/miniblog/engagement.ts):
 * - `ms`/`s`: time on page and scroll depth, stored on this visitor's latest
 *   view of the post in the last 6 hours, never lowering a stored value;
 * - `z`: a click inside an ad zone of the post ("top:<zone id>"), stored as a
 *   click on that zone's TextLink row (created the first time). Only a zone the
 *   post really shows is accepted.
 * Always 204. Previews, bots and other sites' posts are ignored.
 */
export async function handleBeacon(request: Request, orgSlug: string, siteSlug: string): Promise<Response> {
  let raw: unknown = null;
  try {
    raw = JSON.parse((await request.text()).slice(0, 2000));
  } catch {
    return NO_CONTENT();
  }
  const beacon = parseBeacon(raw);
  const visitor = visitorOf(request);
  // A real page always sends Origin with a POST beacon; scripts that leave it out are ignored.
  if (!beacon || visitor.fresh || !request.headers.get("origin") || !sameOrigin(request)) return NO_CONTENT();
  try {
    if (!(await publicSiteMatches(orgSlug))) return NO_CONTENT();
    const loaded = await loadPublicSite(orgSlug, siteSlug);
    if (!loaded || loaded.preview) return NO_CONTENT();
    const db = tenantDb(loaded.organizationId);
    const post = await db.textPost.findFirst({ where: { id: beacon.postId, siteId: loaded.site.id, deletedAt: null, status: "published", publishAt: { lte: loaded.now } }, select: { id: true, topAd: true, contentAd: true, bottomAd: true } });
    if (!post) return NO_CONTENT();
    // Both kinds need a recorded view of this post by this visitor in the last 6 hours.
    const since = new Date(loaded.now.getTime() - 6 * 3600 * 1000);
    const view = await db.textView.findFirst({ where: { postId: post.id, visitorId: visitor.id, createdAt: { gte: since } }, orderBy: { createdAt: "desc" }, select: { id: true } });
    if (!view) return NO_CONTENT();
    if (beacon.activeMs !== null || beacon.scrollPct !== null) {
      // GREATEST in the database, so two beacons arriving together never lower a stored value.
      await withOrgContext(rawPrisma(), loaded.organizationId, (tx) =>
          tx.$executeRawUnsafe(
            `UPDATE text_views SET active_ms = CASE WHEN $2::int IS NULL THEN active_ms ELSE GREATEST(COALESCE(active_ms, 0), $2::int) END,
                                   scroll_pct = CASE WHEN $3::int IS NULL THEN scroll_pct ELSE GREATEST(COALESCE(scroll_pct, -1), $3::int) END
             WHERE id = $1::uuid AND organization_id = $4::uuid`,
            view.id,
            beacon.activeMs,
            beacon.scrollPct,
            loaded.organizationId,
          ),
        );
    }
    if (beacon.zone) await recordZoneClick(request, loaded, post, beacon.zone.slot, beacon.zone.zoneId, visitor.id);
  } catch (error) {
    console.warn("[miniblog] beacon not recorded", error);
  }
  return NO_CONTENT();
}

async function recordZoneClick(request: Request, loaded: LoadedSite, post: { id: string; topAd: string; contentAd: string; bottomAd: string }, slot: AdZoneSlot, zoneId: string, visitorId: string): Promise<void> {
  const choice = parseAdChoice(slot === "top" ? post.topAd : slot === "content" ? post.contentAd : post.bottomAd);
  if (choice.kind !== "code" || choice.id !== zoneId) return;
  const zone = parseAdCodes(loaded.site.adCodes).find((code) => code.id === zoneId);
  if (!zone) return;
  const db = tenantDb(loaded.organizationId);
  const url = adZoneUrl(slot, zoneId);
  const link =
    (await db.textLink.findFirst({ where: { postId: post.id, url }, select: { id: true } })) ??
    (await db.textLink
      .create({ data: { organizationId: loaded.organizationId, siteId: loaded.site.id, postId: post.id, url, label: adZoneLabel(slot, zone.name), kind: "ad" }, select: { id: true } })
      .catch(() => db.textLink.findFirst({ where: { postId: post.id, url }, select: { id: true } })));
  if (!link) return;
  // At most one counted click per visitor, post and zone per minute.
  const recent = await db.textLinkClick.findFirst({ where: { linkId: link.id, visitorId, createdAt: { gte: new Date(loaded.now.getTime() - 60_000) } }, select: { id: true } });
  if (recent) return;
  const settings = await loadFunnelsSettings(loaded.organizationId);
  const params = attributedParams(storedParamsOf(request), undefined, settings.trackedParams, settings.attribution);
  const botReason = classifyTraffic({ userAgent: request.headers.get("user-agent"), ip: clientIpOf(request.headers) });
  await db.textLinkClick.create({ data: { organizationId: loaded.organizationId, siteId: loaded.site.id, postId: post.id, linkId: link.id, botReason, visitorId, ...(params ? { params } : {}) } });
}

/**
 * Salted IP hash for rate limits. The salt prefix stays "funnels:" (with the
 * FUNNELS_IP_SALT override) so hashes stored before the rename still match.
 */
export function hashIp(ip: string | null): string | null {
  const salt = process.env.FUNNELS_IP_SALT || process.env.AUTH_SECRET;
  if (!ip || !salt) return null;
  return createHash("sha256").update(`funnels:${salt}:${ip}`).digest("hex").slice(0, 40);
}

export function clientIp(headers: Headers): string | null {
  return headers.get("x-forwarded-for")?.split(",")[0]?.trim() || headers.get("x-real-ip") || null;
}

export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!origin || !host) return true;
  try {
    return new URL(origin).host === host.split(",")[0]!.trim();
  } catch {
    return false;
  }
}

/** A safe same-site return path from a form ("/b/x/subscribe" or "/subscribe"). */
export function safeBack(value: FormDataEntryValue | null, fallback: string): string {
  const text = typeof value === "string" ? value.trim() : "";
  return /^\/(?!\/)[A-Za-z0-9/_-]{0,200}$/.test(text) ? text : fallback;
}
