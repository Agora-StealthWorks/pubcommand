import { beforeEach, describe, expect, it } from "vitest";
import { allowedRoomOrigins, brandHostMap, brandRoomsOrigin, brandsOnHost, cleanRoomHost, hostOwnership, forgetBrandHosts, orgRoomsHost, orgSlugOfRoomsOrigin, originForBrand, type BrandHostMap } from "./brand-host";
import { RoomsApiError, roomsClient } from "./client";

const config = { baseUrl: "http://rooms.test", publicUrl: "https://watch.example.org", token: "t".repeat(32) };

function fakeApi(answer: () => Response | Promise<Response>) {
  const calls: string[] = [];
  const api = roomsClient("pubcommand:test", config, async (url) => {
    calls.push(url);
    return answer();
  });
  return { api, calls };
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const map: BrandHostMap = {
  supported: true,
  defaultOrigin: "https://live.pubcommand.com",
  hosts: [
    { brandRef: "brand-fms", host: "watch.example.org", origin: "https://watch.example.org", updatedAt: "2026-12-09T00:00:00Z" },
    { brandRef: "brand-a", host: "live.brand-a.com", origin: "https://live.brand-a.com", updatedAt: "2026-12-09T00:00:00Z" },
    { brandRef: "brand-org", host: "validea.pubcommand.com", origin: "https://validea.pubcommand.com", updatedAt: "2026-12-09T00:00:00Z" },
  ],
};

describe("brand room address", () => {
  beforeEach(() => forgetBrandHosts());

  it("uses the brand's stored host, else ROOMS_PUBLIC_URL (never Rooms' old default address)", () => {
    expect(originForBrand(map, "brand-a", config.publicUrl)).toBe("https://live.brand-a.com");
    expect(originForBrand(map, "brand-org", config.publicUrl)).toBe("https://validea.pubcommand.com");
    // A brand that has not chosen (FMS before "Keep") stays where its rooms already open.
    expect(originForBrand(map, "brand-b", config.publicUrl)).toBe("https://watch.example.org");
    expect(originForBrand({ supported: false, defaultOrigin: null, hosts: [] }, "brand-a", "https://watch.example.org/")).toBe("https://watch.example.org");
  });

  it("allows every stored brand host and ROOMS_PUBLIC_URL for staff sign-in", () => {
    expect(allowedRoomOrigins(map, config.publicUrl).sort()).toEqual(["https://live.brand-a.com", "https://validea.pubcommand.com", "https://watch.example.org"]);
    expect(allowedRoomOrigins({ supported: false, defaultOrigin: null, hosts: [] }, config.publicUrl)).toEqual(["https://watch.example.org"]);
  });

  it("lets brands of one organization share a domain, never brands of another organization", () => {
    const shared: BrandHostMap = { ...map, hosts: [...map.hosts, { brandRef: "brand-a2", host: "live.brand-a.com", origin: "https://live.brand-a.com", updatedAt: "2026-12-09T00:00:00Z" }] };
    expect(brandsOnHost(shared, "live.brand-a.com", "brand-a").sort()).toEqual(["brand-a2"]);
    expect(hostOwnership(map, "live.brand-a.com", "brand-new", ["brand-a", "brand-new"])).toBe("sibling");
    expect(hostOwnership(map, "live.brand-a.com", "brand-new", ["brand-new"])).toBe("other_org");
    expect(hostOwnership(map, "live.unused.com", "brand-new", ["brand-new"])).toBeNull();
    expect(hostOwnership(map, "live.brand-a.com", "brand-a", ["brand-a"])).toBeNull();
  });

  it("knows the organization's PubCommand room address", () => {
    expect(orgRoomsHost("validea", "pubcommand.com")).toBe("validea.pubcommand.com");
    expect(orgRoomsHost("validea", "localhost")).toBeNull();
    expect(orgSlugOfRoomsOrigin("https://validea.pubcommand.com", "pubcommand.com")).toBe("validea");
    expect(orgSlugOfRoomsOrigin("http://validea.pubcommand.com", "pubcommand.com")).toBeNull();
    expect(orgSlugOfRoomsOrigin("https://validea.pubcommand.com:8443", "pubcommand.com")).toBeNull();
    expect(orgSlugOfRoomsOrigin("https://validea.pubcommand.com.evil.com", "pubcommand.com")).toBeNull();
    expect(orgSlugOfRoomsOrigin("https://a.b.pubcommand.com", "pubcommand.com")).toBeNull();
    expect(orgSlugOfRoomsOrigin("https://app.pubcommand.com", "pubcommand.com")).toBeNull();
    expect(orgSlugOfRoomsOrigin("https://admin.pubcommand.com", "pubcommand.com")).toBeNull();
    expect(orgSlugOfRoomsOrigin("https://pubcommand.com", "pubcommand.com")).toBeNull();
    expect(orgSlugOfRoomsOrigin("http://acme.localhost:3000", "localhost")).toBe("acme");
  });

  it("cleans hosts like Webinar Rooms does", () => {
    expect(cleanRoomHost(" https://Live.Brand.com/path ")).toBe("live.brand.com");
    expect(cleanRoomHost("localhost")).toBeNull();
    expect(cleanRoomHost("10.0.0.1")).toBeNull();
    expect(cleanRoomHost("live brand.com")).toBeNull();
  });

  it("reads every brand once and caches the answer", async () => {
    const { api, calls } = fakeApi(() => json(200, { defaultOrigin: "https://live.pubcommand.com/", hosts: map.hosts }));
    expect(await brandRoomsOrigin(api, "brand-a")).toBe("https://live.brand-a.com");
    expect(await brandRoomsOrigin(api, "brand-b")).toBe("https://watch.example.org");
    expect(calls).toEqual(["http://rooms.test/live/api/admin/brand-hosts"]);
    forgetBrandHosts();
    await brandRoomsOrigin(api, "brand-a");
    expect(calls).toHaveLength(2);
  });

  it("falls back to ROOMS_PUBLIC_URL when Webinar Rooms has no brand hosts (404) or cannot be reached", async () => {
    const old = fakeApi(() => json(404, { error: "not_found" }));
    expect(await brandRoomsOrigin(old.api, "brand-a")).toBe("https://watch.example.org");
    expect((await brandHostMap(old.api)).supported).toBe(false);
    expect(old.calls).toHaveLength(1);
    forgetBrandHosts();
    const down = fakeApi(() => {
      throw new TypeError("fetch failed");
    });
    expect(await brandRoomsOrigin(down.api, "brand-a")).toBe("https://watch.example.org");
    await brandRoomsOrigin(down.api, "brand-a");
    expect(down.calls).toHaveLength(2);
  });

  it("explains Webinar Rooms' brand-host errors", async () => {
    const { api } = fakeApi(() => json(409, { error: "host_taken" }));
    await expect(api.setBrandHost("brand-a", "live.brand-a.com")).rejects.toMatchObject({ status: 409, message: "Another brand's rooms already use that domain." });
    await expect(api.setBrandHost("bad id!", null)).rejects.toBeInstanceOf(RoomsApiError);
  });
});
