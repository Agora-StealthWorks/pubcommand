import { describe, expect, it, vi } from "vitest";
import { roomsClient } from "./client";

const config = { baseUrl: "http://rooms.test", publicUrl: "https://watch.example.org", token: "t".repeat(32) };

function fakeFetch(status: number, body: unknown) {
  return vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));
}

describe("rooms client: stats for a range and stats reset", () => {
  it("asks for the report with no query when no range is given", async () => {
    const fetch = fakeFetch(200, { viewers: 3 });
    expect((await roomsClient("a", config, fetch).stats("r1")).viewers).toBe(3);
    expect(fetch.mock.calls[0]![0]).toBe("http://rooms.test/live/api/admin/rooms/r1/report");
    expect(fetch.mock.calls[0]![1].method).toBe("GET");
  });

  it("sends from, to and bucket", async () => {
    const fetch = fakeFetch(200, {});
    await roomsClient("a", config, fetch).stats("r1", { from: "2026-12-09T05:00:00.000Z", to: "2026-12-09T20:00:00.000Z", bucket: "five" });
    expect(fetch.mock.calls[0]![0]).toBe("http://rooms.test/live/api/admin/rooms/r1/report?from=2026-12-09T05%3A00%3A00.000Z&to=2026-12-09T20%3A00%3A00.000Z&bucket=five");
  });

  it("turns range errors into plain messages", async () => {
    await expect(roomsClient("a", config, fakeFetch(400, { error: "from_after_to" })).stats("r1", {})).rejects.toMatchObject({ status: 400, message: "The start of the range is after its end." });
    await expect(roomsClient("a", config, fakeFetch(400, { error: "invalid_from" })).stats("r1", {})).rejects.toMatchObject({ code: "invalid_from" });
    await expect(roomsClient("a", config, fakeFetch(400, { error: "invalid_bucket" })).stats("r1", {})).rejects.toMatchObject({ code: "invalid_bucket" });
  });

  it("resets with POST and undoes with DELETE on the same path", async () => {
    const post = fakeFetch(200, { statsResetAt: "2026-12-09T20:00:00.000Z" });
    expect((await roomsClient("a", config, post).resetStats("r1")).statsResetAt).toBe("2026-12-09T20:00:00.000Z");
    expect(post.mock.calls[0]![0]).toBe("http://rooms.test/live/api/admin/rooms/r1/stats-reset");
    expect(post.mock.calls[0]![1].method).toBe("POST");
    const del = fakeFetch(200, { statsResetAt: null });
    await roomsClient("a", config, del).undoStatsReset("r1");
    expect(del.mock.calls[0]![0]).toBe("http://rooms.test/live/api/admin/rooms/r1/stats-reset");
    expect(del.mock.calls[0]![1].method).toBe("DELETE");
  });
});
