import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The boot step that saves every brand's room address (boot-defaults.ts) and the Settings → Domains
 * hook (domain-hosts.ts), against a fake Webinar Rooms. The database parts are stubbed.
 * Free Market Society must keep watch.freemarketsociety.org, saved first; no stored host is ever replaced.
 */

const audits: { org: string; action: string; targetId: string; host: unknown; via: unknown }[] = [];
let customDomains: { brandId: string; hostname: string; targetPath: string; status: string; redirectToHost: string | null }[] = [];

vi.mock("@pubcommand/db", () => ({
  appendOrgAudit: async (org: string, row: { action: string; targetId: string; metadata: { host?: unknown; via?: unknown } }) => {
    audits.push({ org, action: row.action, targetId: row.targetId, host: row.metadata.host, via: row.metadata.via });
  },
  rawPrisma: () => ({ organization: { findUnique: async () => ({ slug: "validea", deletedAt: null }) } }),
  tenantDb: () => ({
    customDomain: {
      findFirst: async ({ where }: { where: { brandId: string; targetPath: string; status: string } }) =>
        customDomains.find((d) => d.brandId === where.brandId && d.targetPath === where.targetPath && d.status === where.status && !d.redirectToHost) ?? null,
      count: async ({ where }: { where: { hostname: string } }) => customDomains.filter((d) => d.hostname === where.hostname).length,
    },
  }),
}));

const { applyDefaultRoomAddresses } = await import("./boot-defaults");
const { syncBrandRoomsHost } = await import("./domain-hosts");
const { forgetBrandHosts } = await import("./brand-host");
const { roomsClient } = await import("./client");

const config = { baseUrl: "http://rooms.test", publicUrl: "https://watch.freemarketsociety.org", token: "t".repeat(32) };
const quiet = { warn: vi.fn(), log: vi.fn() };

function fakeRooms(initial: Record<string, string>, options: { down?: boolean; old?: boolean; refuse?: string } = {}) {
  const hosts = new Map(Object.entries(initial));
  const puts: string[] = [];
  const fetchImpl = async (url: string, init: RequestInit) => {
    if (options.down) throw new TypeError("fetch failed");
    const u = new URL(url);
    if (options.old) return Response.json({ error: "not_found" }, { status: 404 });
    if (init.method === "GET" && u.pathname === "/live/api/admin/brand-hosts") {
      return Response.json({ defaultOrigin: null, hosts: [...hosts].map(([brandRef, host]) => ({ brandRef, host, origin: `https://${host}`, updatedAt: "2026-12-09T00:00:00Z" })) });
    }
    const m = /^\/live\/api\/admin\/brand-hosts\/([^/]+)$/.exec(u.pathname);
    if (init.method === "PUT" && m) {
      const brandRef = m[1]!;
      if (brandRef === options.refuse) return Response.json({ error: "invalid_host" }, { status: 400 });
      const { host } = JSON.parse(String(init.body)) as { host: string };
      puts.push(`${brandRef}=${host}`);
      hosts.set(brandRef, host);
      return Response.json({ brandRef, host, origin: `https://${host}` });
    }
    return Response.json({ error: "not_found" }, { status: 404 });
  };
  return { hosts, puts, api: roomsClient("pubcommand:test", config, fetchImpl) };
}

const brands = [
  { id: "brand-a", organizationId: "org-v", orgSlug: "validea" },
  { id: "brand-fms", organizationId: "org-o", orgSlug: "oxford" },
  { id: "brand-b", organizationId: "org-o", orgSlug: "oxford" },
  { id: "brand-c", organizationId: "org-v", orgSlug: "validea" },
];

function deps(rooms: ReturnType<typeof fakeRooms>, fms: string[] = ["brand-fms"], domains = new Map<string, string>()) {
  return { api: rooms.api, rootDomain: "pubcommand.com", fmsBrandIds: async () => fms, brands: async () => brands, roomDomains: async () => domains, log: quiet };
}

beforeEach(() => {
  forgetBrandHosts();
  audits.length = 0;
  customDomains = [];
});

describe("applyDefaultRoomAddresses (boot)", () => {
  it("saves Free Market Society's address first, then the organization address for every other brand, audited", async () => {
    const rooms = fakeRooms({});
    expect(await applyDefaultRoomAddresses(deps(rooms))).toEqual({ ran: true, saved: 4, failed: 0 });
    expect(rooms.puts[0]).toBe("brand-fms=watch.freemarketsociety.org");
    expect(rooms.puts.slice(1)).toEqual(["brand-a=validea.pubcommand.com", "brand-b=oxford.pubcommand.com", "brand-c=validea.pubcommand.com"]);
    expect(audits.map((a) => [a.targetId, a.action, a.via])).toEqual([
      ["brand-fms", "rooms.brand_host.kept", "boot"],
      ["brand-a", "rooms.brand_host.org_default", "boot"],
      ["brand-b", "rooms.brand_host.org_default", "boot"],
      ["brand-c", "rooms.brand_host.org_default", "boot"],
    ]);
  });

  it("is safe to run again and never overwrites a stored host", async () => {
    const rooms = fakeRooms({ "brand-fms": "watch.freemarketsociety.org", "brand-a": "live.validea.com" });
    await applyDefaultRoomAddresses(deps(rooms));
    expect(rooms.puts).toEqual(["brand-b=oxford.pubcommand.com", "brand-c=validea.pubcommand.com"]);
    forgetBrandHosts();
    rooms.puts.length = 0;
    expect(await applyDefaultRoomAddresses(deps(rooms))).toEqual({ ran: true, saved: 0, failed: 0 });
    expect(rooms.puts).toEqual([]);
    expect(rooms.hosts.get("brand-a")).toBe("live.validea.com");
  });

  it("skips everything when Free Market Society is not found exactly once", async () => {
    for (const fms of [[], ["brand-fms", "brand-b"]]) {
      forgetBrandHosts();
      const rooms = fakeRooms({});
      const result = await applyDefaultRoomAddresses(deps(rooms, fms));
      expect(result.ran).toBe(false);
      expect(rooms.puts).toEqual([]);
    }
    expect(quiet.warn).toHaveBeenCalled();
    expect(audits).toEqual([]);
  });

  it("changes no other brand when Free Market Society's address can't be saved", async () => {
    const rooms = fakeRooms({}, { refuse: "brand-fms" });
    expect(await applyDefaultRoomAddresses(deps(rooms))).toEqual({ ran: false, reason: "fms_failed" });
    expect(rooms.puts).toEqual([]);
  });

  it("skips quietly when Webinar Rooms is down or too old", async () => {
    expect(await applyDefaultRoomAddresses(deps(fakeRooms({}, { down: true })))).toEqual({ ran: false, reason: "unsupported" });
    forgetBrandHosts();
    expect(await applyDefaultRoomAddresses(deps(fakeRooms({}, { old: true })))).toEqual({ ran: false, reason: "unsupported" });
  });

  it("gives a brand with an Active Live Rooms domain that domain", async () => {
    const rooms = fakeRooms({ "brand-fms": "watch.freemarketsociety.org" });
    await applyDefaultRoomAddresses(deps(rooms, ["brand-fms"], new Map([["brand-c", "live.validea.com"]])));
    expect(rooms.hosts.get("brand-c")).toBe("live.validea.com");
  });
});

describe("syncBrandRoomsHost (Settings → Domains, Live Rooms target)", () => {
  const base = { organizationId: "org-v", brandId: "brand-a", actorId: "user-1", via: "domain_check" };
  const opts = (rooms: ReturnType<typeof fakeRooms>) => ({ api: rooms.api, rootDomain: "pubcommand.com" });

  it("stores an Active domain as the brand's address, audited", async () => {
    customDomains = [{ brandId: "brand-a", hostname: "live.validea.com", targetPath: "/live", status: "ACTIVE", redirectToHost: null }];
    const rooms = fakeRooms({ "brand-a": "validea.pubcommand.com" });
    expect(await syncBrandRoomsHost(base, opts(rooms))).toMatchObject({ changed: true, host: "live.validea.com" });
    expect(audits).toEqual([{ org: "org-v", action: "rooms.brand_host.domain_active", targetId: "brand-a", host: "live.validea.com", via: "domain_check" }]);
  });

  it("does nothing while the domain is not Active yet", async () => {
    customDomains = [{ brandId: "brand-a", hostname: "live.validea.com", targetPath: "/live", status: "PENDING_DNS", redirectToHost: null }];
    const rooms = fakeRooms({ "brand-a": "validea.pubcommand.com" });
    expect((await syncBrandRoomsHost(base, opts(rooms))).changed).toBe(false);
    expect(rooms.puts).toEqual([]);
  });

  it("goes back to the organization address when the domain is removed or no longer Active", async () => {
    const rooms = fakeRooms({ "brand-a": "live.validea.com" });
    expect(await syncBrandRoomsHost({ ...base, dropped: ["live.validea.com"] }, opts(rooms))).toMatchObject({ changed: true, host: "validea.pubcommand.com" });
    customDomains = [{ brandId: "brand-a", hostname: "live2.validea.com", targetPath: "/live", status: "ERROR", redirectToHost: null }];
    forgetBrandHosts();
    rooms.hosts.set("brand-a", "live2.validea.com");
    expect(await syncBrandRoomsHost(base, opts(rooms))).toMatchObject({ changed: true, host: "validea.pubcommand.com" });
  });

  it("never moves a brand kept on ROOMS_PUBLIC_URL (Free Market Society), nor a host that is not a domain here", async () => {
    customDomains = [{ brandId: "brand-fms", hostname: "live.fms.org", targetPath: "/live", status: "ACTIVE", redirectToHost: null }];
    const rooms = fakeRooms({ "brand-fms": "watch.freemarketsociety.org", "brand-a": "legacy.validea.com" });
    expect(await syncBrandRoomsHost({ ...base, brandId: "brand-fms" }, opts(rooms))).toMatchObject({ changed: false, reason: "public_host_kept" });
    expect(await syncBrandRoomsHost(base, opts(rooms))).toMatchObject({ changed: false, reason: "kept" });
    expect(rooms.puts).toEqual([]);
  });
});
