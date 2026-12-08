/**
 * Mini-Blog engagement tracking: time on page, scroll depth, ad-zone clicks,
 * referrers and tracked URL parameters. PURE (no DB).
 *
 * - The public post page runs a small first-party tracker. While the page is
 *   visible and the reader is active it counts time; when the reader leaves it
 *   sends one beacon `{ p, ms, s }` (post id, active milliseconds, deepest scroll %)
 *   to `/b/<site>/px` (POST). The server stores it on that visitor's latest view
 *   of the post (never lowering a value already stored).
 * - A click inside an ad zone (Kevel, Taboola, AdSense… code) cannot go through
 *   the /go/ redirect: the network owns those links. The tracker sends
 *   `{ p, z: "top:<zone id>" }` instead, and the click is stored on a TextLink
 *   row whose url is `adzone:top:<zone id>` (kind "ad"), so it shows in the
 *   post's link table next to every other click. Such a row is never a redirect.
 * - Tracked URL parameters (utm_* and the organization's custom ones) are the
 *   organization's Funnels list (Funnels → Settings), so both apps count the same keys.
 */

export const AD_ZONE_SLOTS = ["top", "content", "bottom"] as const;
export type AdZoneSlot = (typeof AD_ZONE_SLOTS)[number];

/** The longest single visit we keep (longer = the tab was left open). */
export const MAX_ACTIVE_MS = 30 * 60 * 1000;
/** A reader who scrolled this far read to the end. */
export const READ_TO_END_PCT = 90;

const ZONE_ID = /^[a-z0-9-]{1,40}$/;

/** "top:kevel-leaderboard" → its parts; null when not a zone key. */
export function parseZoneKey(value: unknown): { slot: AdZoneSlot; zoneId: string } | null {
  if (typeof value !== "string") return null;
  const [slot, zoneId, extra] = value.split(":");
  if (extra !== undefined || !zoneId || !ZONE_ID.test(zoneId) || !(AD_ZONE_SLOTS as readonly string[]).includes(slot ?? "")) return null;
  return { slot: slot as AdZoneSlot, zoneId };
}

/** The TextLink url that counts clicks inside one ad zone of a post. */
export function adZoneUrl(slot: AdZoneSlot, zoneId: string): string {
  return `adzone:${slot}:${zoneId}`;
}

export function isAdZoneUrl(url: string | null | undefined): boolean {
  return typeof url === "string" && url.startsWith("adzone:");
}

/** "Top ad · Kevel leaderboard" for the link table. */
export function adZoneLabel(slot: AdZoneSlot, zoneName: string): string {
  return `${slot === "top" ? "Top ad" : slot === "content" ? "Content ad" : "Bottom ad"} zone · ${zoneName}`;
}

/** A human name for a stored link url: ad zones read "Ad zone (Top)", others the url itself. */
export function linkUrlLabel(url: string): string {
  const zone = url.startsWith("adzone:") ? parseZoneKey(url.slice("adzone:".length)) : null;
  return zone ? `Clicks inside the ${zone.slot} ad zone “${zone.zoneId}”` : url;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type Beacon = { postId: string; activeMs: number | null; scrollPct: number | null; zone: { slot: AdZoneSlot; zoneId: string } | null };

/** A beacon body from the public page, made safe. Null when it names no post or carries nothing. */
export function parseBeacon(raw: unknown): Beacon | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const body = raw as Record<string, unknown>;
  const postId = typeof body.p === "string" && UUID.test(body.p) ? body.p.toLowerCase() : null;
  if (!postId) return null;
  const ms = typeof body.ms === "number" && Number.isFinite(body.ms) && body.ms > 0 ? Math.min(MAX_ACTIVE_MS, Math.round(body.ms)) : null;
  const scroll = typeof body.s === "number" && Number.isFinite(body.s) && body.s >= 0 ? Math.min(100, Math.round(body.s)) : null;
  const zone = parseZoneKey(body.z);
  if (ms === null && scroll === null && !zone) return null;
  return { postId, activeMs: ms, scrollPct: scroll, zone };
}

/**
 * The referrer host a page reports ("www.google.com" → "google.com"). Null for
 * none, garbage, or the Mini-Blog's own host (moving between its pages is not a source).
 */
export function cleanReferrerHost(value: string | null | undefined, ownHost?: string | null): string | null {
  const text = (value ?? "").trim().toLowerCase();
  if (!text || text.length > 253 || !/^[a-z0-9.-]+(:\d{1,5})?$/.test(text)) return null;
  const host = text.replace(/:\d+$/, "").replace(/^www\./, "");
  if (!host.includes(".") && host !== "localhost") return null;
  const own = (ownHost ?? "").toLowerCase().replace(/:\d+$/, "").replace(/^www\./, "");
  return own && host === own ? null : host;
}

/** 0 → "0s", 72_400 → "1m 12s", null → "—". */
export function formatDuration(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms)) return "—";
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes}m ${String(seconds % 60).padStart(2, "0")}s`;
}

/** One traffic dimension: a tracked parameter ("utm_source"), "referrer" or "device". */
export type TrafficAgg = { dimension: string; value: string | null; views: number; unique: number };
export type TrafficClickAgg = { dimension: string; value: string | null; clicks: number; unique: number };
export type TrafficRow = { value: string; views: number; uniqueViews: number; clicks: number; uniqueClickers: number; ctr: number | null };
export type TrafficTable = { dimension: string; label: string; rows: TrafficRow[] };

export const NONE_VALUE = "(none)";

const DIMENSION_LABELS: Record<string, string> = { referrer: "Came from", device: "Device", utm_source: "Source", utm_medium: "Medium", utm_campaign: "Campaign", utm_content: "Content", utm_term: "Term" };

/** A plain name for a traffic table: "Source" for utm_source; any custom key as typed. */
export function dimensionLabel(dimension: string): string {
  return DIMENSION_LABELS[dimension] ?? dimension;
}

/**
 * Views and clicks per value of each dimension, biggest first. Dimensions are
 * shown in the order given (tracked keys first), each with at most `limit` rows.
 * A dimension with no values at all is left out.
 */
export function trafficTables(dimensions: readonly string[], views: readonly TrafficAgg[], clicks: readonly TrafficClickAgg[], limit = 15): TrafficTable[] {
  const out: TrafficTable[] = [];
  for (const dimension of dimensions) {
    const rows = new Map<string, TrafficRow>();
    const row = (value: string | null) => {
      const key = value?.trim() || NONE_VALUE;
      let item = rows.get(key);
      if (!item) rows.set(key, (item = { value: key, views: 0, uniqueViews: 0, clicks: 0, uniqueClickers: 0, ctr: null }));
      return item;
    };
    for (const view of views) {
      if (view.dimension !== dimension) continue;
      const item = row(view.value);
      item.views += view.views;
      item.uniqueViews += view.unique;
    }
    for (const click of clicks) {
      if (click.dimension !== dimension) continue;
      const item = row(click.value);
      item.clicks += click.clicks;
      item.uniqueClickers += click.unique;
    }
    const list = [...rows.values()];
    if (!list.some((item) => item.value !== NONE_VALUE)) continue;
    for (const item of list) item.ctr = item.uniqueViews > 0 ? Math.min(1, item.uniqueClickers / item.uniqueViews) : null;
    list.sort((a, b) => (a.value === NONE_VALUE ? 1 : 0) - (b.value === NONE_VALUE ? 1 : 0) || b.views - a.views || b.clicks - a.clicks || a.value.localeCompare(b.value));
    out.push({ dimension, label: dimensionLabel(dimension), rows: list.slice(0, limit) });
  }
  return out;
}
