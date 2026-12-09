import { beforeEach, describe, expect, it } from "vitest";
import { allowedRoomOrigins, brandHostMap, brandRoomsOrigin, cleanRoomHost, forgetBrandHosts, originForBrand, type BrandHostMap } from "./brand-host";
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
  ],
};

describe("brand room address", () => {
  beforeEach(() => forgetBrandHosts());

  it("uses the brand's host, else the default, else ROOMS_PUBLIC_URL", () => {
    expect(originForBrand(map, "brand-a", config.publicUrl)).toBe("https://live.brand-a.com");
    expect(originForBrand(map, "brand-b", config.publicUrl)).toBe("https://live.pubcommand.com");
    expect(originForBrand({ ...map, defaultOrigin: null }, "brand-b", config.publicUrl)).toBe("https://watch.example.org");
    expect(originForBrand({ supported: false, defaultOrigin: null, hosts: [] }, "brand-a", "https://watch.example.org/")).toBe("https://watch.example.org");
  });

  it("allows every brand's origin, the default and ROOMS_PUBLIC_URL for staff sign-in", () => {
    expect(allowedRoomOrigins(map, config.publicUrl).sort()).toEqual(["https://live.brand-a.com", "https://live.pubcommand.com", "https://watch.example.org"]);
    expect(allowedRoomOrigins({ supported: false, defaultOrigin: null, hosts: [] }, config.publicUrl)).toEqual(["https://watch.example.org"]);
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
    expect(await brandRoomsOrigin(api, "brand-b")).toBe("https://live.pubcommand.com");
    expect(calls).toEqual(["http://rooms.test/api/admin/brand-hosts"]);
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
