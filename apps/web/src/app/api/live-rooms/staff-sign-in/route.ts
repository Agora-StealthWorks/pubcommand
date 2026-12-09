import { randomBytes } from "node:crypto";
import { buildSiteUrl, isAgentEmail } from "@pubcommand/core";
import { appendOrgAudit, rawPrisma } from "@pubcommand/db";
import { NextResponse, type NextRequest } from "next/server";
import { isPrefetchRequest } from "@/features/calendar/prefetch";
import { flattenStaffRoles, loadStaffRoles } from "@/features/live-rooms-sso/staff-roles";
import { allowedReturnUrl, buildStaffPayload, withStaffNone, escapeHtml, signStaffToken, staffDisplayName } from "@/features/live-rooms-sso/token";
import { allowedRoomOrigins, brandHostMap, orgSlugOfRoomsOrigin } from "@/features/rooms/brand-host";
import { roomsClient, roomsConfig } from "@/features/rooms/client";
import { readSession, rootDomain } from "@/lib/auth";
import { roomsAt } from "../../../../../../../modules/rooms/rooms";

export const dynamic = "force-dynamic";

const PATH = "/api/live-rooms/staff-sign-in";

/**
 * Staff sign-in for Live Rooms (Webinar Rooms), on app.<root>: `GET /api/live-rooms/staff-sign-in?return=<room URL>`.
 * A signed-in person with a Live Rooms chat role (organization Settings → Users, or Console → Users) gets a
 * short-lived signed token, posted by their browser to `<rooms origin>/live/api/staff/sso` with the return address.
 * No session: the app login, which comes back here. `return` must be exactly on a Live Rooms
 * address: a host stored for a brand in Webinar Rooms (all brands, cached 60 s), ROOMS_PUBLIC_URL,
 * or the PubCommand address of an organization that exists (`https://<slug>.<root>`, where the
 * middleware forwards /live to Rooms). Origins are compared exactly. The token is posted to that same origin.
 * `silent=1` (Webinar Rooms sends people here when they arrive from PubCommand, and PubCommand's own
 * "open room" links use it): anyone signed out or without a chat role goes straight back to the room
 * with `staff=none`, never to the login page or an error.
 */
export async function GET(request: NextRequest) {
  // Next prefetches links: a prefetch must not sign anyone in or write audit rows.
  if (isPrefetchRequest(request.headers)) return new NextResponse(null, { status: 204, headers: { "cache-control": "no-store" } });

  const config = roomsConfig();
  if (!config) return plain("Live Rooms is not set up on this PubCommand server.", 400);
  const origins = allowedRoomOrigins(await brandHostMap(roomsClient("pubcommand:staff-sign-in", config)), config.publicUrl);
  const asked = request.nextUrl.searchParams.get("return");
  const returnUrl = allowedReturnUrl(asked, origins) ?? allowedReturnUrl(asked, await organizationRoomsOrigin(asked));
  if (!returnUrl) return plain("That Live Rooms address is not allowed. Open the room again and use its staff sign-in link.", 400);

  const silent = request.nextUrl.searchParams.get("silent") === "1";
  const back = () => NextResponse.redirect(withStaffNone(returnUrl), { status: 303, headers: { "cache-control": "no-store", "referrer-policy": "no-referrer" } });

  const auth = await readSession();
  const requestHost = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "";
  if (!auth.user || !auth.session) {
    if (silent) return back();
    const root = rootDomain();
    const self = buildSiteUrl({ rootDomain: root, requestHost, site: { kind: "app" }, pathname: PATH, search: `?return=${encodeURIComponent(returnUrl)}` });
    // (a silent request never reaches the login page)
    const login = buildSiteUrl({ rootDomain: root, requestHost, site: { kind: "app" }, pathname: "/login", search: `?next=${encodeURIComponent(self)}` });
    return NextResponse.redirect(login, { headers: { "cache-control": "no-store" } });
  }
  // AI agents (the MCP page bridge) are not chat staff.
  if (auth.session.id.startsWith("agent:") || isAgentEmail(auth.user.email)) return silent ? back() : noRolePage();

  const entries = await loadStaffRoles(auth.user.id);
  const roles = flattenStaffRoles(entries);
  if (roles.length === 0) return silent ? back() : noRolePage();

  // PubCommand profile pictures (/api/avatar) are for signed-in PubCommand users only, so room viewers
  // could not load them. Rooms shows initials until there is a public staff picture address.
  const photoUrl = null;
  const token = signStaffToken(
    buildStaffPayload({ userId: auth.user.id, name: staffDisplayName(auth.user.name, auth.user.email), photoUrl, roles }),
    config.token,
  );

  for (const organizationId of new Set(entries.map((entry) => entry.organizationId))) {
    const own = entries.filter((entry) => entry.organizationId === organizationId);
    await appendOrgAudit(organizationId, {
      actorId: auth.user.id,
      action: "rooms.staff_sign_in",
      targetType: "user",
      targetId: auth.user.id,
      metadata: { roles: [...new Set(own.map((entry) => entry.role))], brands: own.reduce((sum, entry) => sum + entry.brandRefs.length, 0) },
    });
  }

  // The form posts to the room's own address (its origin passed the allow-list above).
  const roomsOrigin = new URL(returnUrl).origin;
  const nonce = randomBytes(16).toString("base64");
  const action = roomsAt(roomsOrigin, "/api/staff/sso");
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>Signing you in to Live Rooms</title>
<style>body{font-family:system-ui,-apple-system,sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0;background:#f8fafc;color:#0f172a}main{text-align:center;padding:24px}button{font:inherit;font-weight:600;padding:12px 24px;border-radius:8px;border:0;background:#1d4ed8;color:#fff;cursor:pointer;min-height:44px}</style>
</head>
<body>
<main>
<p>Signing you in to Live Rooms&hellip;</p>
<form id="sso" method="post" action="${escapeHtml(action)}">
<input type="hidden" name="token" value="${escapeHtml(token)}">
<input type="hidden" name="return" value="${escapeHtml(returnUrl)}">
<button type="submit">Continue</button>
</form>
</main>
<script nonce="${nonce}">document.getElementById("sso").submit();</script>
</body>
</html>`;
  return new NextResponse(html, {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "referrer-policy": "no-referrer",
      "x-content-type-options": "nosniff",
      // Only the inline submit script (by nonce) runs, and the form may post only to Live Rooms.
      "content-security-policy": `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; form-action ${roomsOrigin}; base-uri 'none'; frame-ancestors 'none'`,
    },
  });
}

/**
 * An organization's PubCommand address (`https://<slug>.<root>`, rooms at /live) when `value` is on
 * one and that organization exists, else no origins. Rooms there are forwarded by the middleware.
 */
async function organizationRoomsOrigin(value: string | null): Promise<string[]> {
  if (!value) return [];
  let origin: string;
  try {
    origin = new URL(value).origin;
  } catch {
    return [];
  }
  const slug = orgSlugOfRoomsOrigin(origin, rootDomain());
  if (!slug) return [];
  const found = await rawPrisma().organization.findFirst({ where: { slug, deletedAt: null }, select: { id: true } });
  return found ? [origin] : [];
}

function plain(message: string, status: number) {
  return new NextResponse(message, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
}

function noRolePage() {
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>No Live Rooms chat role</title>
<style>body{font-family:system-ui,-apple-system,sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0;background:#f8fafc;color:#0f172a}main{max-width:32rem;text-align:center;padding:24px}p{color:#475569}</style>
</head>
<body>
<main>
<h1>You don't have a Live Rooms chat role</h1>
<p>Ask an organization admin to give you one in Settings &rarr; Users.</p>
</main>
</body>
</html>`;
  return new NextResponse(html, {
    status: 403,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "referrer-policy": "no-referrer",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    },
  });
}
