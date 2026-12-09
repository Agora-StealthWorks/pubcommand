import { describe, expect, it, vi } from "vitest";
import { roomsClient } from "./client";

const config = { baseUrl: "http://rooms.test", publicUrl: "https://watch.example.org", token: "t".repeat(32) };

function fakeFetch(status: number, body: unknown) {
  return vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));
}

describe("user badges and the chat log", () => {
  it("lists only the brand's badges", async () => {
    const list = fakeFetch(200, { badges: [{ id: "b1", brandRef: "brand" }, { id: "b2", brandRef: "other" }] });
    expect((await roomsClient("a", config, list).listBadges("brand")).map((b) => b.id)).toEqual(["b1"]);
    expect(list.mock.calls[0]![0]).toBe("http://rooms.test/live/api/admin/badges?brandRef=brand");
    await expect(roomsClient("a", config, fakeFetch(404, { error: "not_found" })).listBadges("brand")).rejects.toMatchObject({ status: 404 });
  });
  it("creates, changes and deletes a badge", async () => {
    const create = fakeFetch(201, { badge: { id: "b3", brandRef: "brand", name: "VIP" } });
    await roomsClient("a", config, create).createBadge({ brandRef: "brand", name: "VIP", rule: "PAID", color: "#c49a4e" });
    expect(create.mock.calls[0]![0]).toBe("http://rooms.test/live/api/admin/badges");
    expect(JSON.parse(String(create.mock.calls[0]![1].body))).toEqual({ brandRef: "brand", name: "VIP", rule: "PAID", color: "#c49a4e" });
    const patch = fakeFetch(200, { badge: { id: "b3" } });
    await roomsClient("a", config, patch).updateBadge("b3", { icon: "" });
    expect(patch.mock.calls[0]![0]).toBe("http://rooms.test/live/api/admin/badges/b3");
    expect(patch.mock.calls[0]![1].method).toBe("PATCH");
    const del = fakeFetch(200, { ok: true });
    await roomsClient("a", config, del).deleteBadge("b3");
    expect(del.mock.calls[0]![1].method).toBe("DELETE");
    await expect(roomsClient("a", config, del).deleteBadge("../rooms")).rejects.toMatchObject({ code: "bad_id" });
  });
  it("reads one channel's log", async () => {
    const fetch = fakeFetch(200, { messages: [{ id: "m1", channelId: "c1", roleLabel: "Publisher", badgeIds: ["b1"] }] });
    const messages = await roomsClient("a", config, fetch).listChatLog("r1", "c1");
    expect(messages[0]?.roleLabel).toBe("Publisher");
    expect(fetch.mock.calls[0]![0]).toBe("http://rooms.test/live/api/admin/rooms/r1/messages?channel=c1");
    const all = fakeFetch(200, { messages: [] });
    await roomsClient("a", config, all).listChatLog("r1");
    expect(all.mock.calls[0]![0]).toBe("http://rooms.test/live/api/admin/rooms/r1/messages");
  });
});
