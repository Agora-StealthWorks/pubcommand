import { createHash, createHmac } from "node:crypto";
import { NextResponse } from "next/server";

/**
 * Live Rooms on an organization's PubCommand address: `https://<org>.<root>/live/*` is forwarded
 * by the middleware to Webinar Rooms (ROOMS_API_URL), whose pages and API all live under /live.
 * Middleware only: synchronous on purpose (an await in the middleware corrupts request bodies,
 * lib/gate-sync.ts), so nothing here touches the database.
 *
 * Request headers sent to Rooms:
 * - `x-rooms-host`: the host the visitor typed, lowercase (Rooms builds links and checks the
 *   brand's address with it),
 * - `x-rooms-proxy`: hex HMAC-SHA256 of that host, keyed with the hex text of
 *   sha256("rooms-proxy:" + ROOMS_API_TOKEN) (Rooms' ADMIN_API_TOKEN; `proxyKey()` in Rooms'
 *   src/lib/http.ts). Without a valid signature Rooms ignores x-rooms-host,
 * - `x-forwarded-proto: https`,
 * - `cookie`: only the Rooms cookies (wr_pass, wr_staff, wr_admin). PubCommand's own cookies
 *   (the session above all) never leave PubCommand.
 * Next's proxy streams both ways (Server-Sent Events, uploads) and passes Rooms' Set-Cookie through
 * unchanged; Rooms sets its cookies without a Domain, so they stay on the organization host.
 */

export const ROOMS_PROXY_PREFIX = "/live";

/** The only cookies Webinar Rooms reads: the viewer pass, the staff pass and its admin session. */
export const ROOMS_PROXY_COOKIES = ["wr_pass", "wr_staff", "wr_admin"] as const;

/** `/live` and everything under it. `/livestream` or `/lively` are not Rooms paths. */
export function isRoomsProxyPath(pathname: string): boolean {
  return pathname === ROOMS_PROXY_PREFIX || pathname.startsWith(`${ROOMS_PROXY_PREFIX}/`);
}

/** The HMAC key: the hex text of sha256("rooms-proxy:" + token), used as a string (as Rooms does). */
export function roomsProxyKey(roomsApiToken: string): string {
  return createHash("sha256").update(`rooms-proxy:${roomsApiToken}`, "utf8").digest("hex");
}

/** x-rooms-proxy for a host. */
export function roomsProxySignature(host: string, roomsApiToken: string): string {
  return createHmac("sha256", roomsProxyKey(roomsApiToken)).update(host, "utf8").digest("hex");
}

/** A Cookie header with only the Rooms cookies, or null when there are none. */
export function roomsCookieHeader(cookie: string | null): string | null {
  if (!cookie) return null;
  const keep = cookie
    .split(";")
    .map((part) => part.trim())
    .filter((part) => {
      const name = part.slice(0, part.indexOf("=") < 0 ? part.length : part.indexOf("=")).trim();
      return (ROOMS_PROXY_COOKIES as readonly string[]).includes(name);
    });
  return keep.length ? keep.join("; ") : null;
}

/** The headers sent on to Rooms: the visitor's, minus every non-Rooms cookie, plus the signed host. */
export function roomsProxyHeaders(incoming: Headers, host: string, roomsApiToken: string): Headers {
  const headers = new Headers(incoming);
  const cookie = roomsCookieHeader(incoming.get("cookie"));
  if (cookie) headers.set("cookie", cookie);
  else headers.delete("cookie");
  const typed = host.trim().toLowerCase();
  headers.set("x-rooms-host", typed);
  headers.set("x-rooms-proxy", roomsProxySignature(typed, roomsApiToken));
  headers.set("x-forwarded-proto", "https");
  return headers;
}

/** ROOMS_API_URL + the path and query as asked (`/live/...` on Rooms). Null without a usable URL. */
export function roomsProxyTarget(pathname: string, search: string, roomsApiUrl: string): URL | null {
  const base = roomsApiUrl.trim().replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(base)) return null;
  try {
    return new URL(pathname + search, base);
  } catch {
    return null;
  }
}

/**
 * The middleware's answer for `/live` on an organization host: a rewrite to Webinar Rooms, or a
 * plain 404 when Live Rooms is not set up (ROOMS_API_URL / ROOMS_API_TOKEN). Null for other paths.
 */
export function roomsProxyResponse(
  request: { headers: Headers; nextUrl: { pathname: string; search: string } },
  host: string,
  env: Record<string, string | undefined> = process.env,
): NextResponse | null {
  const { pathname, search } = request.nextUrl;
  if (!isRoomsProxyPath(pathname)) return null;
  const token = (env.ROOMS_API_TOKEN ?? "").trim();
  const target = roomsProxyTarget(pathname, search, env.ROOMS_API_URL ?? "");
  if (!target || token.length < 16) {
    return new NextResponse("Live Rooms is not set up here.", { status: 404, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
  }
  return NextResponse.rewrite(target, { request: { headers: roomsProxyHeaders(request.headers, host, token) } });
}
