import { describe, expect, it } from "vitest";
import { followLive, publishLive } from "./live-bus";

describe("BrainChat live bus", () => {
  it("has nothing to follow for an answer this process is not writing", () => {
    expect(followLive("not-here", () => undefined)).toBeNull();
  });

  it("forwards each update to followers until they stop", () => {
    publishLive("m1", { status: "RUNNING" });
    const seen: string[] = [];
    const follow = followLive("m1", (state) => seen.push(`${state.status}:${state.text}`))!;
    expect(follow.state.status).toBe("RUNNING");
    publishLive("m1", { text: "Hel" });
    publishLive("m1", { text: "Hello" });
    follow.stop();
    publishLive("m1", { status: "DONE", text: "Hello!" });
    expect(seen).toEqual(["RUNNING:Hel", "RUNNING:Hello"]);
    // A late follower still sees the finished answer.
    expect(followLive("m1", () => undefined)?.state).toMatchObject({ status: "DONE", text: "Hello!" });
  });

  it("never lets a broken follower break the turn", () => {
    publishLive("m2", { status: "RUNNING" });
    followLive("m2", () => {
      throw new Error("boom");
    });
    expect(() => publishLive("m2", { text: "x" })).not.toThrow();
  });

  it("ignores updates after an answer ended (Stop wins over a turn still running)", () => {
    publishLive("m3", { status: "RUNNING", text: "a" });
    publishLive("m3", { status: "FAILED", error: "Stopped." });
    publishLive("m3", { status: "DONE", text: "late" });
    expect(followLive("m3", () => undefined)?.state).toMatchObject({ status: "FAILED", error: "Stopped.", text: "a" });
  });
});
