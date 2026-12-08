import { describe, expect, it } from "vitest";
import type { RemoteRoom, RemoteStream, RemoteTheme, RoomsClient } from "./client";
import { brandRoom, brandStream, brandTheme } from "./server";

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
