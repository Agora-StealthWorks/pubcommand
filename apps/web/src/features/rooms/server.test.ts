import { describe, expect, it, vi } from "vitest";
import { roomsClient, type RemoteRoom, type RemoteStream, type RemoteTheme, type RoomsClient } from "./client";
import { brandRoom, brandStream, brandTheme, ownedTheme, sharedParts, themeCopyBody } from "./server";

const room = (brandRef: string) => ({ id: "r1", brandRef, themeId: "t1" }) as RemoteRoom;
function fakeApi(input: { room?: RemoteRoom; stream?: Partial<RemoteStream>; theme?: Partial<RemoteTheme> }) {
  return {
    getRoom: async () => input.room,
    getStream: async () => input.stream,
    getTheme: async () => input.theme,
  } as unknown as RoomsClient;
}

describe("brand checks", () => {
  it("never returns another brand's room or stream", async () => {
    await expect(brandRoom(fakeApi({ room: room("b1") }), "r1", "b1")).resolves.toMatchObject({ id: "r1" });
    await expect(brandRoom(fakeApi({ room: room("b2") }), "r1", "b1")).rejects.toMatchObject({ status: 404 });
    await expect(brandStream(fakeApi({ stream: { id: "s1", brandRef: "b2" } }), "s1", "b1")).rejects.toMatchObject({ status: 404 });
  });

  it("refuses another brand's theme and marks an unowned theme as not owned", async () => {
    await expect(brandTheme(fakeApi({ theme: { id: "t1", ownerRef: "b2" } }), room("b1"), "b1")).rejects.toMatchObject({ status: 404 });
    await expect(brandTheme(fakeApi({ theme: { id: "t1", ownerRef: null } }), room("b1"), "b1")).resolves.toMatchObject({ owned: false });
    await expect(brandTheme(fakeApi({ theme: { id: "t1", ownerRef: "b1" } }), room("b1"), "b1")).resolves.toMatchObject({ owned: true });
    await expect(brandTheme(fakeApi({ theme: { id: "t1", ownerRef: "b1" } }), room("b2"), "b1")).rejects.toMatchObject({ status: 404 });
  });
});

describe("brand themes", () => {
  it("ownedTheme gives only this brand's own themes", async () => {
    await expect(ownedTheme(fakeApi({ theme: { id: "t1", ownerRef: "b1" } }), "t1", "b1")).resolves.toMatchObject({ id: "t1" });
    await expect(ownedTheme(fakeApi({ theme: { id: "t1", ownerRef: null } }), "t1", "b1")).rejects.toMatchObject({ status: 404 });
    await expect(ownedTheme(fakeApi({ theme: { id: "t1", ownerRef: "b2" } }), "t1", "b1")).rejects.toMatchObject({ status: 404 });
  });

  it("a copied theme keeps its background picture settings and belongs to the brand", () => {
    const body = themeCopyBody(
      { id: "t1", name: "Gold copy", backgroundImageUrl: "https://x.example/bg.jpg", backgroundOverlay: 40, backgroundFixed: false, logoHeight: 64 } as RemoteTheme,
      "b1",
    );
    expect(body).toMatchObject({ name: "Gold copy", ownerRef: "b1", backgroundImageUrl: "https://x.example/bg.jpg", backgroundOverlay: 40, backgroundFixed: false, logoHeight: 64 });
    // A theme from a Webinar Rooms build without background pictures sends none.
    expect("backgroundOverlay" in themeCopyBody({ id: "t2", name: "Old" } as RemoteTheme, "b1")).toBe(false);
  });

  it("the brand's top bar and chat rules come along on new themes", () => {
    expect(sharedParts({ topBar: { links: [] }, chatRules: null })).toEqual({ topBar: { links: [] } });
    expect(sharedParts({ topBar: null, chatRules: null })).toEqual({});
  });

  it("deleteTheme sends DELETE for the theme", async () => {
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    await roomsClient("a", { baseUrl: "http://rooms.test", publicUrl: "https://w.example", token: "t".repeat(32) }, fetch).deleteTheme("t1");
    expect(fetch.mock.calls[0]![0]).toBe("http://rooms.test/live/api/admin/themes/t1");
    expect(fetch.mock.calls[0]![1].method).toBe("DELETE");
  });
});
