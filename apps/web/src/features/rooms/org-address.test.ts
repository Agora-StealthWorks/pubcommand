import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The organization room address (org-address.ts) against a fake Webinar Rooms: it is set for one
 * brand only, never for a brand whose rooms already open somewhere (Free Market Society on
 * ROOMS_PUBLIC_URL), and follows a slug change. The database parts are stubbed.
 */

const audits: { action: string; targetType: string; targetId: string }[] = [];
const pendingDomains = new Map<string, string>();

vi.mock("@pubcommand/db", () => ({
  appendOrgAudit: async (_org: string, row: { action: string; targetType: string; targetId: string }) => {
    audits.push({ action: row.action, targetType: row.targetType, targetId: row.targetId });
  },
  tenantDb: () => ({ brand: { findMany: async () => [{ id: "brand-a" }, { id: "brand-b" }, { id: "brand-fms" }] } }),
}));
vi.mock("./room-address", () => ({
  roomDomainFor: async (_org: string, brandId: string) => (pendingDomains.has(brandId) ? { hostname: pendingDomains.get(brandId) } : null),
}));

const { autoOrgRoomAddress, moveOrgRoomAddresses, setOrgRoomAddress } = await import("./org-address");
const { forgetBrandHosts } = await import("./brand-host");
const { roomsClient } = await import("./client");

const config = { baseUrl: "http://rooms.test", publicUrl: "https://watch.freemarketsociety.org", token: "t".repeat(32) };

/** A Webinar Rooms brand-hosts API (382150f and later: several brands may store the same host). */
function fakeRooms(initial: Record<string, string>) {
  const hosts = new Map(Object.entries(initial));
  const puts: string[] = [];
  const fetchImpl = async (url: string, init: RequestInit) => {
    const u = new URL(url);
    if (init.method === "GET" && u.pathname === "/live/api/admin/brand-hosts") {
      return Response.json({ defaultOrigin: null, hosts: [...hosts].map(([brandRef, host]) => ({ brandRef, host, origin: `https://${host}`, updatedAt: "2026-12-09T00:00:00Z" })) });
    }
    const m = /^\/live\/api\/admin\/brand-hosts\/([^/]+)$/.exec(u.pathname);
    if (init.method === "PUT" && m) {
      const brandRef = m[1]!;
      const { host } = JSON.parse(String(init.body)) as { host: string };
      puts.push(`${brandRef}=${host}`);
      hosts.set(brandRef, host);
      return Response.json({ brandRef, host, origin: `https://${host}` });
    }
    return Response.json({ error: "not_found" }, { status: 404 });
  };
  return { hosts, puts, fetchImpl, api: roomsClient("pubcommand:test", config, fetchImpl) };
}

beforeEach(() => {
  forgetBrandHosts();
  audits.length = 0;
  pendingDomains.clear();
});

describe("setOrgRoomAddress", () => {
  it("stores <org>.<root> for that one brand", async () => {
    const rooms = fakeRooms({ "brand-fms": "watch.freemarketsociety.org" });
    expect(await setOrgRoomAddress(rooms.api, "brand-a", "validea", "pubcommand.com")).toEqual({ ok: true, host: "validea.pubcommand.com", changed: true });
    expect(rooms.puts).toEqual(["brand-a=validea.pubcommand.com"]);
    expect(rooms.hosts.get("brand-fms")).toBe("watch.freemarketsociety.org");
    expect(await setOrgRoomAddress(rooms.api, "brand-a", "validea", "pubcommand.com")).toEqual({ ok: true, host: "validea.pubcommand.com", changed: false });
    expect(rooms.puts).toHaveLength(1);
  });

  it("lets every brand of the organization share the organization address", async () => {
    const rooms = fakeRooms({ "brand-a": "validea.pubcommand.com" });
    expect(await setOrgRoomAddress(rooms.api, "brand-b", "validea", "pubcommand.com")).toEqual({ ok: true, host: "validea.pubcommand.com", changed: true });
    expect(rooms.hosts.get("brand-a")).toBe("validea.pubcommand.com");
    expect(rooms.hosts.get("brand-b")).toBe("validea.pubcommand.com");
  });

  it("refuses without a public root domain", async () => {
    const rooms = fakeRooms({});
    expect((await setOrgRoomAddress(rooms.api, "brand-a", "validea", "localhost")).ok).toBe(false);
    expect(rooms.puts).toEqual([]);
  });
});

describe("autoOrgRoomAddress (a brand's first room)", () => {
  const base = { organizationId: "org-1", orgSlug: "validea", actorId: "user-1", rootDomain: "pubcommand.com" };

  it("never moves a brand that already has rooms (Free Market Society on ROOMS_PUBLIC_URL)", async () => {
    const rooms = fakeRooms({});
    expect(await autoOrgRoomAddress({ ...base, api: rooms.api, brandId: "brand-fms", hadRooms: true })).toBeNull();
    expect(rooms.puts).toEqual([]);
  });

  it("never changes a brand that already has an address", async () => {
    const rooms = fakeRooms({ "brand-a": "live.brand-a.com" });
    expect(await autoOrgRoomAddress({ ...base, api: rooms.api, brandId: "brand-a", hadRooms: false })).toBeNull();
    expect(rooms.puts).toEqual([]);
  });

  it("leaves a brand whose own domain is being connected", async () => {
    pendingDomains.set("brand-a", "live.brand-a.com");
    const rooms = fakeRooms({});
    expect(await autoOrgRoomAddress({ ...base, api: rooms.api, brandId: "brand-a", hadRooms: false })).toBeNull();
    expect(rooms.puts).toEqual([]);
  });

  it("gives a new brand's first room the organization address, audited", async () => {
    const rooms = fakeRooms({ "brand-fms": "watch.freemarketsociety.org" });
    expect(await autoOrgRoomAddress({ ...base, api: rooms.api, brandId: "brand-a", hadRooms: false })).toBe("validea.pubcommand.com");
    expect(rooms.puts).toEqual(["brand-a=validea.pubcommand.com"]);
    expect(audits).toEqual([{ action: "rooms.brand_host.org_default", targetType: "brand_host", targetId: "brand-a" }]);
  });

  it("gives a second brand's first room the same organization address", async () => {
    const rooms = fakeRooms({ "brand-a": "validea.pubcommand.com" });
    expect(await autoOrgRoomAddress({ ...base, api: rooms.api, brandId: "brand-b", hadRooms: false })).toBe("validea.pubcommand.com");
    expect(rooms.hosts.get("brand-b")).toBe("validea.pubcommand.com");
  });

  it("does nothing on a Webinar Rooms build without brand addresses", async () => {
    const api = roomsClient("pubcommand:test", config, async () => Response.json({ error: "not_found" }, { status: 404 }));
    expect(await autoOrgRoomAddress({ ...base, api, brandId: "brand-a", hadRooms: false })).toBeNull();
  });
});

describe("moveOrgRoomAddresses (the organization's slug changed)", () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
    vi.unstubAllGlobals();
  });

  it("moves every brand of the organization on the old organization address, and only those", async () => {
    const rooms = fakeRooms({ "brand-a": "validea.pubcommand.com", "brand-b": "validea.pubcommand.com", "brand-fms": "watch.freemarketsociety.org", "brand-other-org": "validea.pubcommand.com" });
    vi.stubGlobal("fetch", rooms.fetchImpl);
    process.env.ROOMS_API_URL = config.baseUrl;
    process.env.ROOMS_API_TOKEN = config.token;
    process.env.ROOMS_PUBLIC_URL = config.publicUrl;
    const moved = await moveOrgRoomAddresses({ organizationId: "org-1", oldSlug: "validea", newSlug: "validea-research", actorId: "user-1", rootDomain: "pubcommand.com" });
    expect(moved).toBe(2);
    expect(rooms.puts.sort()).toEqual(["brand-a=validea-research.pubcommand.com", "brand-b=validea-research.pubcommand.com"]);
    expect(rooms.hosts.get("brand-other-org")).toBe("validea.pubcommand.com");
    expect(rooms.hosts.get("brand-fms")).toBe("watch.freemarketsociety.org");
    expect(audits.map((a) => a.action)).toEqual(["rooms.brand_host.slug_moved", "rooms.brand_host.slug_moved"]);
  });
});
