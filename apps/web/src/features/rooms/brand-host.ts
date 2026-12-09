import { RoomsApiError, type RemoteBrandHost, type RoomsClient } from "./client";

/**
 * Where a brand's rooms are opened (its "room address"). Webinar Rooms owns the answer
 * (`GET /api/admin/brand-hosts`): the brand's own domain when it has one, else the default
 * PubCommand address (DEFAULT_PUBLIC_URL there, e.g. https://live.pubcommand.com). When Rooms
 * gives neither (an older build answers 404, or no default is set) PubCommand falls back to
 * ROOMS_PUBLIC_URL, which is how every link was built before brand addresses.
 *
 * The whole list (every brand) is read once and kept for 60 seconds in-process, on globalThis
 * under a Symbol.for key (pages, actions and route handlers are bundled separately), so one read
 * serves every link on a page and the staff sign-in allow-list.
 */

export type BrandHostMap = {
  /** False when Webinar Rooms has no brand-hosts API (older build) or could not be read. */
  supported: boolean;
  /** The address brands without their own domain use; null when Rooms has none set. */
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

/** The brand's own host in Rooms, or null. */
export function brandHostOf(map: BrandHostMap, brandId: string): string | null {
  const row = map.hosts.find((h) => h.brandRef === brandId);
  return row ? cleanRoomHost(row.host) : null;
}

/** The brand's room address: its own domain, else Rooms' default, else ROOMS_PUBLIC_URL (as configured). */
export function originForBrand(map: BrandHostMap, brandId: string, publicUrl: string): string {
  const host = brandHostOf(map, brandId);
  if (host) return `https://${host}`;
  return map.defaultOrigin ?? publicUrl.replace(/\/+$/, "");
}

/** Every origin a room can be on: each brand's host, the default address, and ROOMS_PUBLIC_URL's origin. */
export function allowedRoomOrigins(map: BrandHostMap, publicUrl: string): string[] {
  const out = new Set<string>();
  const pub = originOf(publicUrl);
  if (pub) out.add(pub);
  if (map.defaultOrigin) out.add(map.defaultOrigin);
  for (const h of map.hosts) {
    const host = cleanRoomHost(h.host);
    if (host) out.add(`https://${host}`);
  }
  return [...out];
}

/** The address PubCommand builds this brand's viewer links on (room links, short links, images, the bot endpoint). */
export async function brandRoomsOrigin(api: Pick<RoomsClient, "brandHosts" | "config">, brandId: string): Promise<string> {
  return originForBrand(await brandHostMap(api), brandId, api.config.publicUrl);
}
