import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentContext } from "./context";

/**
 * The Live Rooms bot tools against a fake Webinar Rooms (fake fetch): the stored key goes only into the
 * Authorization header, never into a URL, a result or an error; brand choice; permissions; audit.
 */

const KEY = "wrb_SECRETsecretSECRETsecret0123";
const stored = new Map<string, { botId: string; key: string }>();
const audits: { action: string; targetType: string; targetId?: string | null; metadata?: unknown }[] = [];

vi.mock("@pubcommand/db", () => ({ appendOrgAudit: async (_org: string, entry: (typeof audits)[number]) => void audits.push(entry) }));
vi.mock("../rooms/bot-key", () => ({
  loadBotKey: async (_org: string, brandId: string) => stored.get(brandId) ?? null,
  brandsWithBotKeys: async (_org: string, ids: string[]) => new Set(ids.filter((id) => stored.has(id))),
}));
vi.mock("./context", () => ({
  agentCan: (ctx: { grants: Record<string, string[]> }, permission: string, brandId: string) => (ctx.grants[brandId] ?? []).includes(permission),
  pickBrand: (ctx: AgentContext, wanted: unknown) => (typeof wanted === "string" && wanted ? (ctx.brands.find((b) => b.id === wanted || b.slug === wanted || b.name === wanted) ?? null) : (ctx.brands[0] ?? null)),
}));

const { roomBotTools } = await import("./rooms-bot-tools");

const env = { ROOMS_API_URL: "https://rooms-api.example.com", ROOMS_API_TOKEN: "admin-token-0123456789", ROOMS_PUBLIC_URL: "https://rooms.example.com" };
const calls: { url: string; init: RequestInit }[] = [];
let answer: (url: string, init: RequestInit) => { status: number; body: unknown } = () => ({ status: 200, body: {} });
const fakeFetch = async (url: string, init: RequestInit) => {
  calls.push({ url, init });
  const { status, body } = answer(url, init);
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
};
const tools = roomBotTools({ fetch: fakeFetch, env });
const tool = (name: string) => tools.find((t) => t.name === name)!;

const brandA = { id: "aaaaaaaa-0000-4000-8000-000000000001", name: "Alpha", slug: "alpha" };
const brandB = { id: "bbbbbbbb-0000-4000-8000-000000000002", name: "Beta", slug: "beta" };
const ALL = ["rooms.read", "rooms.live"];

function ctx(grants: Record<string, string[]> = { [brandA.id]: ALL, [brandB.id]: ALL }, overrides: Partial<AgentContext> = {}) {
  return {
    scope: "organization",
    organization: { id: "org-1", slug: "org", name: "Org" },
    agent: { id: "agent-1", name: "Bot agent", platform: "claude", userId: "user-1", ownerUserId: "owner-1" },
    subject: { entitledModuleIds: ["rooms"] },
    brands: [brandA, brandB],
    effects: ["read", "write"],
    grants,
    ...overrides,
  } as unknown as AgentContext;
}

const leaks = (value: unknown) => JSON.stringify(value).includes(KEY) || JSON.stringify(value).includes("SECRETsecret");

beforeEach(() => {
  stored.clear();
  audits.length = 0;
  calls.length = 0;
  stored.set(brandA.id, { botId: "bot_1", key: KEY });
});

describe("Live Rooms bot tools", () => {
  it("declares read, read, write on the rooms app", () => {
    expect(tools.map((t) => [t.name, t.effect])).toEqual([
      ["list_room_bot_channels", "read"],
      ["read_room_chat", "read"],
      ["post_room_message", "write"],
    ]);
    expect(tool("post_room_message").permission).toBe("rooms.live");
  });

  it("is offered only to organization agents with Live Rooms", () => {
    expect(tool("list_room_bot_channels").available(ctx())).toBe(true);
    expect(tool("list_room_bot_channels").available(ctx(undefined, { scope: "platform" }))).toBe(false);
    expect(tool("list_room_bot_channels").available(ctx(undefined, { subject: { entitledModuleIds: [] } as unknown as AgentContext["subject"] }))).toBe(false);
    expect(tool("post_room_message").available(ctx({ [brandA.id]: ["rooms.read"] }))).toBe(false);
  });

  it("lists channels with the key only in the Authorization header", async () => {
    answer = () => ({ status: 200, body: { bot: { id: "bot_1", name: "Market Close" }, channels: [{ id: "ch_1", name: "Alerts", locked: true, closed: false, room: { id: "r1", slug: "room", title: "Room", status: "LIVE" } }] } });
    const result = await tool("list_room_bot_channels").run(ctx(), {});
    expect(calls[0]!.url).toBe("https://rooms-api.example.com/live/api/bot/channels");
    expect((calls[0]!.init.headers as Record<string, string>).authorization).toBe(`Bearer ${KEY}`);
    expect(calls[0]!.url).not.toContain("wrb_");
    expect(result.data).toMatchObject({ brand: "Alpha", bot: { id: "bot_1" }, channels: [{ id: "ch_1" }] });
    expect(leaks(result)).toBe(false);
  });

  it("reads a channel with channel and since in the query", async () => {
    answer = () => ({ status: 200, body: { messages: [{ id: "m1", name: "Ann", body: "Hi", role: "VIEWER", replyToId: null, createdAt: "2026-12-09T15:00:01.000Z" }] } });
    const result = await tool("read_room_chat").run(ctx(), { channelId: "ch_1", since: "2026-12-09T15:00:00Z" });
    const url = new URL(calls[0]!.url);
    expect(url.pathname).toBe("/live/api/bot/messages");
    expect(url.searchParams.get("channel")).toBe("ch_1");
    expect(url.searchParams.get("since")).toBe("2026-12-09T15:00:00.000Z");
    expect(result.data).toMatchObject({ latest: "2026-12-09T15:00:01.000Z", messages: [{ id: "m1" }] });
    await expect(tool("read_room_chat").run(ctx(), { channelId: "bad id?x=1" })).rejects.toThrow(/not a channel id/);
  });

  it("posts as the bot and audits without the text or the key", async () => {
    answer = () => ({ status: 201, body: { message: { id: "msg_9", createdAt: "2026-12-09T15:01:00.000Z" } } });
    const result = await tool("post_room_message").run(ctx(), { channelId: "ch_1", body: "  The market closed up 1.2%.  " });
    expect(calls[0]!.init.method).toBe("POST");
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ channelId: "ch_1", body: "The market closed up 1.2%." });
    expect(result).toMatchObject({ targetType: "room_message", targetId: "msg_9" });
    expect(audits).toEqual([expect.objectContaining({ action: "rooms.bot.agent_posted", targetType: "room_message", targetId: "msg_9" })]);
    expect(JSON.stringify(audits)).not.toContain("market closed");
    expect(leaks(audits)).toBe(false);
  });

  it("never puts the key in an error", async () => {
    for (const status of [400, 401, 403, 404, 429, 500]) {
      answer = () => ({ status, body: { error: `boom ${KEY}` } });
      const error = await tool("post_room_message").run(ctx(), { channelId: "ch_1", body: "hi" }).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(Error);
      expect(leaks((error as Error).message), String(status)).toBe(false);
    }
    answer = () => ({ status: 400, body: { error: "invalid", issues: [{ path: "body", message: "too long" }] } });
    const error = (await tool("post_room_message").run(ctx(), { channelId: "ch_1", body: "hi" }).catch((e: unknown) => e)) as Error;
    expect(error.message).toMatch(/too long/);
    expect(audits).toEqual([]);
  });

  it("picks the brand: named, default with a key, or the only one with a key", async () => {
    answer = () => ({ status: 200, body: { bot: { id: "bot_2", name: "B" }, channels: [] } });
    stored.set(brandB.id, { botId: "bot_2", key: "wrb_otherKEYotherKEYother99" });
    await tool("list_room_bot_channels").run(ctx(), { brand: "beta" });
    expect((calls[0]!.init.headers as Record<string, string>).authorization).toBe("Bearer wrb_otherKEYotherKEYother99");
    // No brand named: the default (first) brand has a key.
    await tool("list_room_bot_channels").run(ctx(), {});
    expect((calls[1]!.init.headers as Record<string, string>).authorization).toBe(`Bearer ${KEY}`);
    // The default has no key: the only brand with one.
    stored.delete(brandA.id);
    await tool("list_room_bot_channels").run(ctx(), {});
    expect((calls[2]!.init.headers as Record<string, string>).authorization).toBe("Bearer wrb_otherKEYotherKEYother99");
    stored.clear();
    await expect(tool("list_room_bot_channels").run(ctx(), {})).rejects.toThrow(/No brand has a room bot/);
    await expect(tool("list_room_bot_channels").run(ctx(), { brand: "beta" })).rejects.toThrow(/Beta has no room bot/);
  });

  it("checks rooms.live in the brand before posting", async () => {
    await expect(tool("post_room_message").run(ctx({ [brandA.id]: ["rooms.read"], [brandB.id]: ALL }), { channelId: "ch_1", body: "hi", brand: "alpha" })).rejects.toThrow(/rooms\.live/);
    expect(calls).toEqual([]);
  });
});
