import { GATE_COOKIE, SESSION_COOKIE } from "@pubcommand/auth/edge";
import { decideAdminAccess, resolveSite, staffTwoFactorRequiredBy, type PlatformRole } from "@pubcommand/core";
import { NextResponse, type NextRequest } from "next/server";
import { customDomainResponse, customRoomsResponse, stripCustomDomainHeaders } from "./features/domains/middleware";
import { roomsProxyResponse } from "./features/rooms/proxy";
import { GATE_RETRY_COOKIE, openGateSync } from "./lib/gate-sync";

export async function middleware(request: NextRequest) {
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  const rootDomain = process.env.ROOT_DOMAIN ?? "localhost";
  const site = resolveSite(host, rootDomain, request.nextUrl.searchParams);
  if (site.kind === "unknown") {
    // Custom domains (Settings → Domains): a host we do not own may be an org's
    // custom domain, which serves only that org's public pages. Anything else
    // stays a 404. See features/domains/middleware.ts. `/live…` goes to Live Rooms first, synchronously.
    const live = customRoomsResponse(request, site.host, rootDomain);
    if (live) return live;
    const custom = await customDomainResponse(request, site.host, rootDomain);
    return custom ?? new NextResponse("Unknown host", { status: 404 });
  }

  // Live Rooms: /live and /live/* on an organization host are Webinar Rooms' public pages and API,
  // forwarded before any sign-in or organization handling (features/rooms/proxy.ts). Custom domains
  // (Settings → Domains) are forwarded above, with their own host.
  if (site.kind === "org") {
    const rooms = roomsProxyResponse(request, host ?? "");
    if (rooms) return rooms;
  }

  const { pathname, search } = request.nextUrl;
  // Internal /sites/* paths are only reached through the rewrites below. Middleware
  // never runs on its own rewrites, so a request that arrives here for /sites came
  // from outside. Refuse it even if it carries our internal header.
  if (pathname === "/sites" || pathname.startsWith("/sites/")) {
    return new NextResponse("Not found", { status: 404 });
  }

  // Custom-domain headers are only ever set by customDomainResponse above.
  const requestHeaders = stripCustomDomainHeaders(new Headers(request.headers));
  requestHeaders.set("x-pc-pathname", pathname);
  requestHeaders.set("x-pc-search", search);
  requestHeaders.set("x-pc-site", site.kind);
  requestHeaders.set("x-pc-rewrite", "1");
  // The HTTP method, for checks made where the request itself is not at hand (an AI agent's
  // read-only pass is good for GET and HEAD only, lib/auth.ts).
  requestHeaders.set("x-pc-method", request.method);

  if (pathname === "/viewport" || pathname.startsWith("/viewport/")) {
    return NextResponse.next({ request: { headers: requestHeaders } });
  }

  if (site.kind === "admin") {
    const secret = process.env.AUTH_SECRET ?? "";
    const token = request.cookies.get(GATE_COOKIE)?.value;
    // Synchronous on purpose: an await here corrupts request bodies (uploads lost their files). See lib/gate-sync.ts.
    const gate = secret && token ? openGateSync(token, secret) : null;
    const decision = decideAdminAccess({
      pathname,
      hasSession: Boolean(request.cookies.get(SESSION_COOKIE)?.value),
      staffRole: (gate?.role as PlatformRole | undefined) ?? null,
      // A pass written while 2FA was on still says mfa: false; with 2FA off it must not send staff to /2fa.
      mfaVerified: Boolean(gate?.mfa) || !staffTwoFactorRequiredBy(process.env),
      gateRetried: Boolean(request.cookies.get(GATE_RETRY_COOKIE)?.value),
    });
    if (decision.type === "refresh") {
      const refresh = request.nextUrl.clone();
      refresh.pathname = "/api/auth/gate";
      refresh.search = `?next=${encodeURIComponent(pathname + search)}`;
      return NextResponse.redirect(refresh);
    }
    if (decision.type === "reject") {
      return new NextResponse("Platform staff only.", {
        status: 403,
        headers: { "content-type": "text/plain; charset=utf-8" },
      });
    }
    if (decision.type === "login") {
      const login = request.nextUrl.clone();
      login.pathname = "/login";
      login.search = `?next=${encodeURIComponent(pathname + search)}`;
      return NextResponse.redirect(login);
    }
    if (decision.type === "mfa" && pathname !== "/2fa") {
      const enroll = request.nextUrl.clone();
      enroll.pathname = "/2fa";
      enroll.search = "";
      return NextResponse.redirect(enroll);
    }
  }

  if (pathname.startsWith("/api/")) {
    return NextResponse.next({ request: { headers: requestHeaders } });
  }

  // OAuth discovery for AI agent connectors (MCP server at /api/mcp on organization hosts, and on
  // the admin host for platform agents, and the app host: one address for every organization).
  const discoveryPath =
    site.kind !== "org" && site.kind !== "admin" && site.kind !== "app"
      ? null
      : pathname === "/.well-known/oauth-protected-resource" || pathname.startsWith("/.well-known/oauth-protected-resource/")
        ? "/api/oauth/protected-resource"
        : pathname === "/.well-known/oauth-authorization-server" || pathname.startsWith("/.well-known/oauth-authorization-server/") || pathname === "/.well-known/openid-configuration"
          ? "/api/oauth/metadata"
          : null;
  if (discoveryPath) {
    const discovery = request.nextUrl.clone();
    discovery.pathname = discoveryPath;
    return NextResponse.rewrite(discovery, { request: { headers: requestHeaders } });
  }

  // iSpy (the Intel app) is at /ispy; its pages live in the intel route folders. Old /intel links on
  // organization hosts move permanently to /ispy. The console keeps its own /intel pages (VidRipper),
  // and serves /ispy too because it reuses iSpy's video pages, whose links say /ispy.
  if (site.kind === "org" && (pathname === "/intel" || pathname.startsWith("/intel/"))) {
    const moved = request.nextUrl.clone();
    moved.pathname = `/ispy${pathname.slice("/intel".length)}`;
    return NextResponse.redirect(moved, 308);
  }
  // VidRipper is its own app at /vidripper (sites/org/[slug]/vidripper reuses iSpy's video pages).
  // Old iSpy video links on organization hosts move there permanently.
  const ispyVideos = pathname === "/ispy/videos" || pathname.startsWith("/ispy/videos/");
  if (site.kind === "org" && ispyVideos) {
    const moved = request.nextUrl.clone();
    moved.pathname = `/vidripper${pathname.slice("/ispy/videos".length)}`;
    return NextResponse.redirect(moved, 308);
  }
  // The console's own iSpy pages live at /ispy (sites/admin/ispy); its reuse of the video pages
  // (links say /vidripper, older ones /ispy/videos) maps onto the console's /intel/videos (VidRipper).
  const consoleVideos = site.kind === "admin" && (pathname === "/vidripper" || pathname.startsWith("/vidripper/"));
  const ispyRoute = site.kind === "org" ? pathname === "/ispy" || pathname.startsWith("/ispy/") : site.kind === "admin" && ispyVideos;
  const routePath = consoleVideos
    ? `/intel/videos${pathname.slice("/vidripper".length)}`
    : ispyRoute
      ? `/intel${pathname.slice("/ispy".length)}`
      : pathname;

  const url = request.nextUrl.clone();
  const suffix = routePath === "/" ? "" : routePath;
  // Sign-in pages work on every host (org, app, admin): /login and the "Forgot your password?" reset page.
  if (pathname === "/login") url.pathname = "/sites/marketing/login";
  else if (pathname === "/reset-password") url.pathname = "/sites/marketing/reset-password";
  else if (site.kind === "marketing") url.pathname = `/sites/marketing${suffix}`;
  else if (site.kind === "app") url.pathname = `/sites/app${suffix}`;
  else if (site.kind === "admin") url.pathname = `/sites/admin${suffix}`;
  // Public pages on an org host work without sign-in, so they live outside the org
  // layout that sends anonymous visitors to the login page.
  // /register is an organization's public sign-up page (off unless the org turns it on).
  else if (pathname === "/register") url.pathname = `/sites/public/${site.slug}/register`;
  // /p/... are token-gated pages (e.g. CUB review links) → /sites/public/<slug>/...
  else if (pathname === "/p" || pathname.startsWith("/p/")) url.pathname = `/sites/public/${site.slug}${pathname.slice(2)}`;
  // /f/<form> and /embed/<form> are public form links.
  else if (/^\/(f|embed)\/[a-z0-9-]/.test(pathname)) url.pathname = `/sites/public/${site.slug}${pathname}`;
  // /l/<funnel> are public launch funnels; /b/<site> are public Mini-Blogs (/t/<site> is their old path);
  // /w/<site> are public websites (Websites app).
  else if (/^\/(l|b|t|w)\/[a-z0-9-]/.test(pathname)) url.pathname = `/sites/public/${site.slug}${pathname}`;
  else url.pathname = `/sites/org/${site.slug}${suffix}`;

  return NextResponse.rewrite(url, { request: { headers: requestHeaders } });
}

export const config = {
  // Node.js runtime (stable in Next 15.5) so the custom-domain lookup can use
  // Prisma in-process with a small in-memory cache; Edge cannot reach the DB.
  runtime: "nodejs",
  // /brand/* is PubCommand's own logo and icons (apps/web/public/brand), served as static files on every host.
  // /api/extension/* (the PubCommand Extension's Bearer-key API) skips middleware entirely: with Node.js
  // middleware, Next 15.5 swaps the request body for its buffered copy without waiting for the upload to end
  // (next-server.js calls body.finalize() unawaited), so a route that starts before a slow, large upload has
  // finished (VidRipper's page screenshot) reads a cut-up body. Those routes need nothing middleware sets.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|brand/|api/extension/).*)"],
};
