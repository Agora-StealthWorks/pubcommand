import { createHash, createHmac } from "node:crypto";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isRoomsProxyPath, roomsCookieHeader, roomsProxyHeaders, roomsProxyKey, roomsProxySignature, roomsProxyTarget } from "./proxy";

// The custom-domain lookup reads the database: stubbed with two domains of the "validea" organization.
const lookups: string[] = [];
vi.mock("@/features/domains/resolve", () => ({
  resolveCustomHost: async (host: string) => {
    lookups.push(host);
    if (host === "live.validea.com") return { organizationId: "org-v", orgSlug: "validea", targetPath: "/live", redirectToHost: null };
    if (host === "validea.com") return { organizationId: "org-v", orgSlug: "validea", targetPath: "/w/site", redirectToHost: null };
    if (host === "www.live.validea.com") return { organizationId: "org-v", orgSlug: "validea", targetPath: "/live", redirectToHost: "live.validea.com" };
    return null;
  },
  clearCustomHostCache: () => undefined,
}));

const { middleware } = await import("@/middleware");

const TOKEN = "rooms-admin-token-0123456789";

/** What Webinar Rooms checks (src/lib/http.ts requestHost): HMAC keyed with the hex text of sha256("rooms-proxy:" + ADMIN_API_TOKEN). */
function roomsSideSignature(host: string, token: string): string {
  const key = createHash("sha256").update(`rooms-proxy:${token}`).digest("hex");
  return createHmac("sha256", key).update(host).digest("hex");
}

/** The request headers the middleware hands on (x-middleware-override-headers + x-middleware-request-*). */
function forwarded(response: Response): Record<string, string> {
  const names = (response.headers.get("x-middleware-override-headers") ?? "").split(",").map((n) => n.trim()).filter(Boolean);
  return Object.fromEntries(names.map((n) => [n, response.headers.get(`x-middleware-request-${n}`) ?? ""]));
}

describe("the Live Rooms proxy helpers", () => {
  it("matches /live and /live/* only", () => {
    expect(isRoomsProxyPath("/live")).toBe(true);
    expect(isRoomsProxyPath("/live/free-room")).toBe(true);
    expect(isRoomsProxyPath("/live/api/rooms/free-room/stream")).toBe(true);
    expect(isRoomsProxyPath("/livestream")).toBe(false);
    expect(isRoomsProxyPath("/rooms/abc/live")).toBe(false);
    expect(isRoomsProxyPath("/reporting/live")).toBe(false);
  });

  it("signs the host exactly as Webinar Rooms checks it", () => {
    expect(roomsProxyKey(TOKEN)).toBe(createHash("sha256").update(`rooms-proxy:${TOKEN}`).digest("hex"));
    expect(roomsProxySignature("validea.pubcommand.com", TOKEN)).toBe(roomsSideSignature("validea.pubcommand.com", TOKEN));
    expect(roomsProxySignature("validea.pubcommand.com", TOKEN)).not.toBe(roomsSideSignature("other.pubcommand.com", TOKEN));
    expect(roomsProxySignature("validea.pubcommand.com", TOKEN)).not.toBe(roomsSideSignature("validea.pubcommand.com", "another-token-0123456789"));
  });

  it("keeps only the Rooms cookies", () => {
    expect(roomsCookieHeader("pc_session=abc; wr_pass=p1; theme=dark; wr_staff=s1; wr_admin=a1")).toBe("wr_pass=p1; wr_staff=s1; wr_admin=a1");
    expect(roomsCookieHeader("pc_session=abc; pc_gate=g")).toBeNull();
    expect(roomsCookieHeader("wr_pass_x=1; xwr_pass=2")).toBeNull();
    expect(roomsCookieHeader(null)).toBeNull();
  });

  it("builds the headers: signed host, https, Rooms cookies only", () => {
    const h = roomsProxyHeaders(new Headers({ cookie: "auth_session=secret; wr_pass=p1", "x-rooms-host": "evil.example", "x-rooms-proxy": "forged", accept: "text/event-stream" }), "Validea.PubCommand.com", TOKEN);
    expect(h.get("cookie")).toBe("wr_pass=p1");
    expect(h.get("x-rooms-host")).toBe("validea.pubcommand.com");
    expect(h.get("x-rooms-proxy")).toBe(roomsSideSignature("validea.pubcommand.com", TOKEN));
    expect(h.get("x-forwarded-proto")).toBe("https");
    expect(h.get("accept")).toBe("text/event-stream");
    expect(roomsProxyHeaders(new Headers({ cookie: "auth_session=secret" }), "a.pubcommand.com", TOKEN).has("cookie")).toBe(false);
  });

  it("keeps the path and query on ROOMS_API_URL", () => {
    expect(roomsProxyTarget("/live/s/ol", "?utm_source=x", "https://rooms.up.railway.app/")?.toString()).toBe("https://rooms.up.railway.app/live/s/ol?utm_source=x");
    expect(roomsProxyTarget("/live", "", "not a url")).toBeNull();
  });
});

describe("the middleware forwards /live on organization hosts", () => {
  const saved = { ...process.env };
  beforeEach(() => {
    process.env.ROOT_DOMAIN = "pubcommand.com";
    process.env.ROOMS_API_URL = "https://rooms.up.railway.app";
    process.env.ROOMS_API_TOKEN = TOKEN;
  });
  afterEach(() => {
    process.env = { ...saved };
  });

  const run = (host: string, path: string, init: { method?: string; cookie?: string; body?: string; contentType?: string } = {}) =>
    middleware(
      new NextRequest(`https://${host}${path}`, {
        method: init.method ?? "GET",
        headers: { host, ...(init.cookie ? { cookie: init.cookie } : {}), ...(init.contentType ? { "content-type": init.contentType } : {}) },
        body: init.body,
      }),
    );

  it("rewrites a room to Webinar Rooms with the signed host and only the Rooms cookies", async () => {
    const response = await run("validea.pubcommand.com", "/live/free-room?utm_source=email", { cookie: "auth_session=pc-secret; pc_gate=g; wr_pass=viewer" });
    expect(response.headers.get("x-middleware-rewrite")).toBe("https://rooms.up.railway.app/live/free-room?utm_source=email");
    const headers = forwarded(response);
    expect(headers["x-rooms-host"]).toBe("validea.pubcommand.com");
    expect(headers["x-rooms-proxy"]).toBe(roomsSideSignature("validea.pubcommand.com", TOKEN));
    expect(headers["x-forwarded-proto"]).toBe("https");
    expect(headers.cookie).toBe("wr_pass=viewer");
    // PubCommand's own markers are not sent to Rooms.
    expect(headers["x-pc-site"]).toBeUndefined();
  });

  it("drops the cookie header entirely when there is no Rooms cookie (the PubCommand session never leaves)", async () => {
    const response = await run("validea.pubcommand.com", "/live/api/rooms/free-room/stream", { cookie: "auth_session=pc-secret" });
    expect(response.headers.get("x-middleware-rewrite")).toBe("https://rooms.up.railway.app/live/api/rooms/free-room/stream");
    const names = (response.headers.get("x-middleware-override-headers") ?? "").split(",");
    expect(names).not.toContain("cookie");
  });

  it("forwards posts (form and upload routes) the same way", async () => {
    const response = await run("validea.pubcommand.com", "/live/api/staff/sso", { method: "POST", body: "token=t&return=x", contentType: "application/x-www-form-urlencoded" });
    expect(response.headers.get("x-middleware-rewrite")).toBe("https://rooms.up.railway.app/live/api/staff/sso");
    expect(forwarded(response)["content-type"]).toBe("application/x-www-form-urlencoded");
  });

  it("leaves other hosts and paths alone", async () => {
    for (const host of ["app.pubcommand.com", "admin.pubcommand.com", "pubcommand.com", "www.pubcommand.com"]) {
      const target = (await run(host, "/live/free-room")).headers.get("x-middleware-rewrite") ?? "";
      expect(target.startsWith("https://rooms.up.railway.app")).toBe(false);
    }
    const page = (await run("validea.pubcommand.com", "/livestream")).headers.get("x-middleware-rewrite") ?? "";
    expect(new URL(page, "https://x").pathname).toBe("/sites/org/validea/livestream");
    const controls = (await run("validea.pubcommand.com", "/rooms/r1/live")).headers.get("x-middleware-rewrite") ?? "";
    expect(new URL(controls, "https://x").pathname).toBe("/sites/org/validea/rooms/r1/live");
  });

  it("answers 404 when Live Rooms is not set up", async () => {
    delete process.env.ROOMS_API_URL;
    const response = await run("validea.pubcommand.com", "/live/free-room");
    expect(response.status).toBe(404);
    expect(response.headers.get("x-middleware-rewrite")).toBeNull();
  });
});

describe("the middleware forwards Live Rooms on custom domains (Settings → Domains)", () => {
  const saved = { ...process.env };
  beforeEach(() => {
    process.env.ROOT_DOMAIN = "pubcommand.com";
    process.env.ROOMS_API_URL = "https://rooms.up.railway.app";
    process.env.ROOMS_API_TOKEN = TOKEN;
    lookups.length = 0;
  });
  afterEach(() => {
    process.env = { ...saved };
  });
  const run = (host: string, path: string, method = "GET") => middleware(new NextRequest(`https://${host}${path}`, { method, headers: { host, cookie: "wr_pass=v; other=x" } }));

  it("sends every path of a Live Rooms domain to Webinar Rooms under /live, signed with the custom host", async () => {
    const home = await run("live.validea.com", "/");
    expect(home.headers.get("x-middleware-rewrite")).toBe("https://rooms.up.railway.app/live");
    const room = await run("live.validea.com", "/free-room?x=1");
    expect(room.headers.get("x-middleware-rewrite")).toBe("https://rooms.up.railway.app/live/free-room?x=1");
    const headers = forwarded(room);
    expect(headers["x-rooms-host"]).toBe("live.validea.com");
    expect(headers["x-rooms-proxy"]).toBe(roomsSideSignature("live.validea.com", TOKEN));
    expect(headers.cookie).toBe("wr_pass=v");
  });

  it("forwards /live on any custom domain before the lookup (no await before an upload's body)", async () => {
    const response = await run("validea.com", "/live/api/rooms/r/upload", "POST");
    expect(response.headers.get("x-middleware-rewrite")).toBe("https://rooms.up.railway.app/live/api/rooms/r/upload");
    expect(forwarded(response)["x-rooms-host"]).toBe("validea.com");
    expect(lookups).toEqual([]);
  });

  it("keeps the other pages of a custom domain, and the www redirect", async () => {
    const page = (await run("validea.com", "/about")).headers.get("x-middleware-rewrite") ?? "";
    expect(new URL(page, "https://x").pathname).toBe("/sites/public/validea/w/site/about");
    const www = await run("www.live.validea.com", "/free-room");
    expect(www.status).toBe(308);
    expect(www.headers.get("location")).toBe("https://live.validea.com/free-room");
    expect((await run("unknown.example.com", "/")).status).toBe(404);
  });
});
