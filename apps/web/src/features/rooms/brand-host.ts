import { organizationPublicUrl, resolveSite } from "@pubcommand/core";
import { RoomsApiError, type RemoteBrandHost, type RoomsClient } from "./client";

/**
 * Where a brand's rooms are opened (its "room address"). Webinar Rooms owns the answer: the host
 * stored for the brand (`GET /live/api/admin/brand-hosts`). That host is one of:
 * - the organization's PubCommand address, `<org slug>.<root domain>` (the default: PubCommand
 *   forwards `/live/*` there to Webinar Rooms, apps/web/src/middleware.ts),
 * - the brand's own domain (a CNAME to the Webinar Rooms service, Live Rooms → Room address),
 * - ROOMS_PUBLIC_URL's host, kept on purpose (Free Market Society's watch.freemarketsociety.org).
 * A brand with no stored host is one that has not chosen yet: its links use ROOMS_PUBLIC_URL, where
 * rooms opened before brand addresses existed. Rooms' own DEFAULT_PUBLIC_URL is no longer used.
 * Every Rooms path is under /live (`roomsAt` in modules/rooms/rooms.ts).
 *
 * The whole list (every brand) is read once and kept for 60 seconds in-process, on globalThis
 * under a Symbol.for key (pages, actions and route handlers are bundled separately), so one read
 * serves every link on a page and the staff sign-in allow-list.
 */

export type BrandHostMap = {
  /** False when Webinar Rooms has no brand-hosts API (older build) or could not be read. */
  supported: boolean;
  /** Webinar Rooms' DEFAULT_PUBLIC_URL, if it still has one. Not used for links any more. */
  defaultOrigin: string | null;
  hosts: RemoteBrandHost[];
};

const TTL_MS = 60_000;
const KEY = Symbol.for("pubcommand.rooms.brand-hosts");
type Cached = { at: number; baseUrl: string; value: BrandHostMap };
const store = globalThis as unknown as Record<symbol, Cached | undefined>;

const EMPTY: BrandHostMap = { supported: false, defaultOrigin: null, hosts: [] };

/** A hostname as people type it ("https://Live.Brand.com/" → "live.brand.com"); null when it is not one. Same rule as Webinar Rooms. */
export function cleanRoomHost(input: string): string | null {
  const h = input.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  return /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(h) ? h : null;
}

/** The origin of an address ("https://x.com/path" → "https://x.com"), or null. */
export function originOf(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:" ? u.origin : null;
  } catch {
    return null;
  }
}

/** The host of an address ("https://watch.x.org" → "watch.x.org"), or null. */
export function hostOf(url: string | null | undefined): string | null {
  const origin = originOf(url);
  return origin ? new URL(origin).host : null;
}

/**
 * The organization's PubCommand room host, `<org slug>.<root domain>` (e.g. validea.pubcommand.com),
 * or null when there is no public root domain (local development on localhost).
 */
export function orgRoomsHost(orgSlug: string, rootDomain: string): string | null {
  const root = rootDomain.trim().toLowerCase().replace(/^\.+|\.+$/g, "").replace(/:\d+$/, "");
  if (!root || root === "localhost" || root === "127.0.0.1") return null;
  return cleanRoomHost(`${orgSlug}.${root}`);
}

/**
 * The organization slug when `origin` is exactly an organization's PubCommand address
 * (`https://<slug>.<root>`, or `http://<slug>.localhost` in development), else null. Whether that
 * organization exists is the caller's check.
 */
export function orgSlugOfRoomsOrigin(origin: string, rootDomain: string): string | null {
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return null;
  }
  if (url.username || url.password || url.pathname !== "/" || url.search || url.hash) return null;
  const site = resolveSite(url.host, rootDomain);
  if (site.kind !== "org" || url.hostname === "localhost" || url.hostname === "127.0.0.1") return null;
  const expected = new URL(organizationPublicUrl(site.slug, rootDomain));
  // Development (`http://<slug>.localhost:<port>`): any port. Otherwise the exact https origin.
  const same = expected.hostname.endsWith(".localhost") ? expected.protocol === url.protocol && expected.hostname === url.hostname : expected.origin === url.origin;
  return same ? site.slug : null;
}

/** Reads every brand's address from Webinar Rooms (cached 60 s). Never throws: on trouble it says "not supported". */
export async function brandHostMap(api: Pick<RoomsClient, "brandHosts" | "config">, now = Date.now()): Promise<BrandHostMap> {
  const hit = store[KEY];
  if (hit && hit.baseUrl === api.config.baseUrl && now - hit.at < TTL_MS) return hit.value;
  let value: BrandHostMap;
  try {
    const data = await api.brandHosts();
    value = {
      supported: true,
      defaultOrigin: originOf(data?.defaultOrigin ?? null),
      hosts: (Array.isArray(data?.hosts) ? data.hosts : []).filter((h) => typeof h?.brandRef === "string" && !!cleanRoomHost(String(h.host ?? ""))),
    };
  } catch (error) {
    // 404: a Webinar Rooms build before brand addresses. Remember that like an answer.
    if (error instanceof RoomsApiError && error.status === 404) value = EMPTY;
    // Unreachable or failing: keep the last answer if there is one; try again next time.
    else return hit && hit.baseUrl === api.config.baseUrl ? hit.value : EMPTY;
  }
  store[KEY] = { at: now, baseUrl: api.config.baseUrl, value };
  return value;
}

/** Forget the cached list (after this server changed a brand's address). */
export function forgetBrandHosts(): void {
  store[KEY] = undefined;
}

/** The host stored for the brand in Rooms, or null. */
export function brandHostOf(map: BrandHostMap, brandId: string): string | null {
  const row = map.hosts.find((h) => h.brandRef === brandId);
  return row ? cleanRoomHost(row.host) : null;
}

/** Other brands that store this host in Rooms (several brands may share one host since Webinar Rooms 382150f). */
export function brandsOnHost(map: BrandHostMap, host: string, exceptBrandId: string): string[] {
  const want = host.toLowerCase();
  return map.hosts.filter((h) => h.brandRef !== exceptBrandId && cleanRoomHost(h.host) === want).map((h) => h.brandRef);
}

/**
 * Who already uses a domain in Rooms, for "Connect domain": "sibling" when another brand of the same
 * organization stores it (this brand may share it), "other_org" when a brand of another
 * organization does (refused), null when no other brand does.
 */
export function hostOwnership(map: BrandHostMap, host: string, brandId: string, orgBrandIds: readonly string[]): "sibling" | "other_org" | null {
  const others = brandsOnHost(map, host, brandId);
  if (others.some((id) => !orgBrandIds.includes(id))) return "other_org";
  return others.length ? "sibling" : null;
}

/** The brand's room origin: its stored host, else ROOMS_PUBLIC_URL (as configured; where rooms opened before brand addresses). */
export function originForBrand(map: BrandHostMap, brandId: string, publicUrl: string): string {
  const host = brandHostOf(map, brandId);
  if (host) return `https://${host}`;
  return originOf(publicUrl) ?? publicUrl.replace(/\/+$/, "");
}

/**
 * Origins of every stored brand host and ROOMS_PUBLIC_URL's origin. Staff sign-in also accepts
 * organization addresses (`orgSlugOfRoomsOrigin` + the organization exists), checked separately.
 */
export function allowedRoomOrigins(map: BrandHostMap, publicUrl: string): string[] {
  const out = new Set<string>();
  const pub = originOf(publicUrl);
  if (pub) out.add(pub);
  for (const h of map.hosts) {
    const host = cleanRoomHost(h.host);
    if (host) out.add(`https://${host}`);
  }
  return [...out];
}

/** The origin PubCommand builds this brand's viewer links on (room links, short links, images, the bot endpoint). Add paths with `roomsAt` / `roomUrl`. */
export async function brandRoomsOrigin(api: Pick<RoomsClient, "brandHosts" | "config">, brandId: string): Promise<string> {
  return originForBrand(await brandHostMap(api), brandId, api.config.publicUrl);
}
