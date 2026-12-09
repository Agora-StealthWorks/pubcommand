import { describe, expect, it, vi } from "vitest";
import { RoomsApiError, errorMessage, roomsClient, roomsConfig } from "./client";

const config = { baseUrl: "http://rooms.test", publicUrl: "https://watch.example.org", token: "t".repeat(32) };

function fakeFetch(status: number, body: unknown) {
  return vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));
}

describe("rooms config", () => {
  it("needs an http(s) address and a long token", () => {
    expect(roomsConfig({})).toBeNull();
    expect(roomsConfig({ ROOMS_API_URL: "http://localhost:3110/", ROOMS_API_TOKEN: "short" })).toBeNull();
    expect(roomsConfig({ ROOMS_API_URL: "http://localhost:3110/", ROOMS_API_TOKEN: "x".repeat(20) })).toEqual({ baseUrl: "http://localhost:3110", publicUrl: "http://localhost:3110", token: "x".repeat(20) });
    expect(roomsConfig({ ROOMS_API_URL: "https://a.test", ROOMS_API_TOKEN: "x".repeat(20), ROOMS_PUBLIC_URL: "https://watch.example.org/" })?.publicUrl).toBe("https://watch.example.org");
  });
});

describe("rooms client", () => {
  it("sends the bearer token, the actor and the brand filter", async () => {
    const fetch = fakeFetch(200, { rooms: [{ id: "r1", brandRef: "brand 1" }, { id: "r2", brandRef: "other" }] });
    const rooms = await roomsClient("pubcommand:user-1", config, fetch).listRooms("brand 1");
    // Another brand's room is dropped even if Webinar Rooms returned it.
    expect(rooms.map((r) => r.id)).toEqual(["r1"]);
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe("http://rooms.test/live/api/admin/rooms?brandRef=brand%201");
    expect((init.headers as Record<string, string>).authorization).toBe(`Bearer ${config.token}`);
    expect((init.headers as Record<string, string>)["x-actor"]).toBe("pubcommand:user-1");
  });

  it("posts JSON for live controls", async () => {
    const fetch = fakeFetch(200, { room: { id: "r1", mode: "LIVE_CHAT" } });
    await roomsClient("a", config, fetch).setMode("r1", "LIVE_CHAT");
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe("http://rooms.test/live/api/admin/rooms/r1/mode");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({ mode: "LIVE_CHAT" });
  });

  it("duplicates a room with a name and address, and reports a taken address", async () => {
    const fetch = fakeFetch(201, { room: { id: "r2", slug: "outlook-copy" } });
    expect((await roomsClient("a", config, fetch).duplicateRoom("r1", { title: "Outlook (copy)", slug: "outlook-copy" })).id).toBe("r2");
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe("http://rooms.test/live/api/admin/rooms/r1/duplicate");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({ title: "Outlook (copy)", slug: "outlook-copy" });
    await expect(roomsClient("a", config, fakeFetch(409, { error: "already_exists", fields: ["slug"] })).duplicateRoom("r1", {})).rejects.toMatchObject({ status: 409 });
  });

  it("never puts an unsafe id into a path", async () => {
    const fetch = fakeFetch(200, {});
    await expect(roomsClient("a", config, fetch).getRoom("../streams")).rejects.toBeInstanceOf(RoomsApiError);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("turns API errors into messages people can act on", async () => {
    await expect(roomsClient("a", config, fakeFetch(409, { error: "already_exists" })).createRoom({})).rejects.toMatchObject({ status: 409, message: "That link name is already used by another room." });
    await expect(roomsClient("a", config, fakeFetch(400, { error: "reserved_slug" })).updateRoom("r1", { slug: "live" })).rejects.toMatchObject({ status: 400, code: "reserved_slug", message: "That address is taken by a page of its own" });
    await expect(roomsClient("a", config, fakeFetch(409, { error: "stream_in_use" })).deleteStream("s1")).rejects.toMatchObject({ code: "stream_in_use" });
    const down = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    await expect(roomsClient("a", config, down).listStreams("b")).rejects.toMatchObject({ code: "unreachable" });
  });

  it("chat, script and stats endpoints", async () => {
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify({ channels: [], messages: [], count: 2, ok: true, channel: { id: "c1" }, message: { id: "m1" } }), { status: 200 }));
    const api = roomsClient("a", config, fetch);
    await api.listChannels("r1");
    await api.createChannel("r1", { name: "Ideas", staffOnly: false });
    await api.updateChannel("c1", { name: "Ideas 2" });
    await api.deleteChannel("c1");
    await api.listMessages("r1");
    await api.postMessage("r1", { channelId: "c1", body: "Hi", name: "Host" });
    await api.setMessageHidden("m1", true);
    await api.putScript("r1", [{ atSecond: 5, name: "Dana", body: "Hi" }]);
    const calls = fetch.mock.calls.map(([url, init]) => `${init.method} ${url.replace("http://rooms.test/live/api/admin", "")}`);
    expect(calls).toEqual([
      "GET /rooms/r1/channels",
      "POST /rooms/r1/channels",
      "PATCH /channels/c1",
      "DELETE /channels/c1",
      "GET /rooms/r1/messages",
      "POST /rooms/r1/messages",
      "PATCH /messages/m1",
      "PUT /rooms/r1/script",
    ]);
    expect(JSON.parse(String(fetch.mock.calls[6]![1].body))).toEqual({ hidden: true });
    expect(JSON.parse(String(fetch.mock.calls[7]![1].body))).toEqual({ messages: [{ atSecond: 5, name: "Dana", body: "Hi" }] });
    await expect(roomsClient("a", config, fakeFetch(409, { error: "last_channel" })).deleteChannel("c1")).rejects.toMatchObject({ message: expect.stringMatching(/at least one chat channel/) });
  });

  it("CTA folders and firing several at once", async () => {
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify({ ctas: [{ id: "a" }], folders: [{ id: "f1", name: "Tue", sortOrder: 0 }], folder: { id: "f1" }, ok: true }), { status: 200 }));
    const api = roomsClient("a", config, fetch);
    expect(await api.listCtas("r1")).toEqual({ ctas: [{ id: "a" }], folders: [{ id: "f1", name: "Tue", sortOrder: 0 }] });
    await api.showCtas("r1", { show: true, ctaIds: ["a", "b"] });
    await api.showCtas("r1", { show: false, folderId: "f1" });
    await api.createCtaFolder("r1", { name: "Tue" });
    await api.updateCtaFolder("f1", { name: "Wed" });
    await api.deleteCtaFolder("f1");
    const calls = fetch.mock.calls.map(([url, init]) => `${init.method} ${url.replace("http://rooms.test/live/api/admin", "")}`);
    expect(calls).toEqual(["GET /rooms/r1/ctas", "POST /rooms/r1/ctas/show", "POST /rooms/r1/ctas/show", "POST /rooms/r1/cta-folders", "PATCH /cta-folders/f1", "DELETE /cta-folders/f1"]);
    expect(JSON.parse(String(fetch.mock.calls[1]![1].body))).toEqual({ show: true, ctaIds: ["a", "b"] });
    expect(JSON.parse(String(fetch.mock.calls[2]![1].body))).toEqual({ show: false, folderId: "f1" });
    // An unsafe id in the list never reaches Webinar Rooms.
    await expect(api.showCtas("r1", { show: true, ctaIds: ["a", "../x"] })).rejects.toBeInstanceOf(RoomsApiError);
    expect(fetch).toHaveBeenCalledTimes(6);
    // An older Webinar Rooms without folders.
    expect(await roomsClient("a", config, fakeFetch(200, { ctas: [] })).listCtas("r1")).toEqual({ ctas: [], folders: [] });
  });

  it("joins validation issues", () => {
    expect(errorMessage(400, { error: "invalid", issues: [{ path: "slug", message: "Lowercase letters" }] }).message).toBe("slug: Lowercase letters");
    expect(errorMessage(401, { error: "unauthorized" }).message).toMatch(/ROOMS_API_TOKEN/);
    expect(errorMessage(400, { error: "stream_not_in_brand" }).message).toMatch(/own brand/);
  });
});

describe("bots and event chats", () => {
  it("lists only the brand's bots and creates one with its key", async () => {
    const list = fakeFetch(200, { bots: [{ id: "b1", brandRef: "brand" }, { id: "b2", brandRef: "other" }] });
    expect((await roomsClient("a", config, list).listBots("brand")).map((b) => b.id)).toEqual(["b1"]);
    expect(list.mock.calls[0]![0]).toBe("http://rooms.test/live/api/admin/bots?brandRef=brand");
    const create = fakeFetch(201, { bot: { id: "b3", brandRef: "brand", name: "Alerts" }, key: "secret-key" });
    const made = await roomsClient("a", config, create).createBot({ brandRef: "brand", name: "Alerts" });
    expect(made.key).toBe("secret-key");
    expect(JSON.parse(String(create.mock.calls[0]![1].body))).toEqual({ brandRef: "brand", name: "Alerts" });
  });
  it("reads the event chat list as a plain array or wrapped", async () => {
    const chat = { id: "c1", name: "Dec 9", eventStartsAt: null, status: "closed", communityRoomId: null, removeAt: null, messageCount: 3 };
    expect(await roomsClient("a", config, fakeFetch(200, [chat])).listEventChats("r1")).toEqual([chat]);
    expect(await roomsClient("a", config, fakeFetch(200, { eventChats: [chat] })).listEventChats("r1")).toEqual([chat]);
    await expect(roomsClient("a", config, fakeFetch(404, { error: "not_found" })).listEventChats("r1")).rejects.toMatchObject({ status: 404 });
  });
});
