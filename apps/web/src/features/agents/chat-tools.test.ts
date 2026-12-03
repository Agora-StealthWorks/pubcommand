import { describe, expect, it } from "vitest";
import { strictSafeSchema } from "@pubcommand/ai";
import { BRAINCHAT_AGENT_TOOLS, agentChatTools, toChatTool } from "./chat-tools";
import type { AgentContext } from "./context";
import { INSIGHT_TOOLS, SALES_TOOL_NAMES } from "./insight-tools";
import { ALWAYS_TOOLS, TOOL_GROUPS } from "../brain-chat/router";
import { toolOffered } from "./tools";

/** A platform context: every platform tool is available (the subject is never consulted for these). */
const platform = { scope: "platform", level: "platform_viewer", effects: ["read"], allowAdminActions: false, brands: [], organization: { id: "o", slug: "pubcommand-console", name: "Console" }, agent: { id: "brainchat", name: "BrainChat", platform: "brainchat", userId: "u", ownerUserId: "u" } } as unknown as AgentContext;

describe("BrainChat agent tools", () => {
  it("makes every property required but nullable and drops nulls before the call", async () => {
    let seen: Record<string, unknown> | null = null;
    const tool = toChatTool(
      {
        name: "t",
        title: "T",
        description: "d",
        inputSchema: { type: "object", properties: { a: { type: "string", description: "A" }, n: { type: "integer", minimum: 1 } }, additionalProperties: false },
        effect: "read",
        available: () => true,
        run: async (_ctx, args) => {
          seen = args;
          return { data: { ok: true } };
        },
      },
      platform,
    );
    expect(tool.inputSchema).toMatchObject({ required: ["a", "n"], properties: { a: { anyOf: [{ type: "string", description: "A" }, { type: "null" }], description: "A" } } });
    expect(await tool.run({ a: "x", n: null })).toBe('{"ok":true}');
    expect(seen).toEqual({ a: "x" });
  });

  it("returns tool errors to the model instead of throwing", async () => {
    const tool = toChatTool({ name: "t", title: "T", description: "d", inputSchema: { type: "object", properties: {} }, effect: "read", available: () => true, run: async () => Promise.reject(new Error("nope")) }, platform);
    expect(await tool.run({})).toEqual({ error: "nope" });
  });

  it("gives Agora sales only to staff who may view Reporting", () => {
    const support = agentChatTools(platform, { staffRole: "SUPPORT", names: [...SALES_TOOL_NAMES, "track_record_publications"] }).map((t) => t.name);
    const admin = agentChatTools(platform, { staffRole: "SUPER_ADMIN", names: [...SALES_TOOL_NAMES, "track_record_publications"] }).map((t) => t.name);
    expect(support).toEqual(["track_record_publications"]);
    expect(admin).toEqual([...SALES_TOOL_NAMES, "track_record_publications"]);
  });

  it("sends only read-only tools, each in a router group, with strict-safe schemas", () => {
    const grouped = new Set([...ALWAYS_TOOLS, ...Object.values(TOOL_GROUPS).flatMap((g) => g.tools)]);
    for (const name of BRAINCHAT_AGENT_TOOLS) expect(grouped.has(name), name).toBe(true);
    for (const tool of INSIGHT_TOOLS) {
      expect(tool.effect, tool.name).toBe("read");
      expect(JSON.stringify(strictSafeSchema(tool.inputSchema)), tool.name).not.toMatch(/"(minimum|maximum)"/);
    }
    // Sales stay console-only.
    const org = { ...platform, scope: "organization" } as AgentContext;
    for (const tool of INSIGHT_TOOLS.filter((t) => SALES_TOOL_NAMES.includes(t.name))) expect(toolOffered(org, tool)).toBe(false);
  });
});

describe("insight tools for organization agents", () => {
  const subject = { userId: "u", organizationId: "org-1", roleId: "r", membershipBrandId: null, membershipWorkspaceId: null, grants: [], exclusions: [], entitledModuleIds: [], permissionModules: {} };
  const org = { scope: "organization", level: "custom", effects: ["read", "write", "delete", "admin"], allowAdminActions: false, organization: { id: "org-1", slug: "acme", name: "Acme" }, brands: [{ id: "b1", name: "Brand", slug: "brand" }], subject, agent: { id: "a", userId: "u" } } as unknown as AgentContext;
  const tool = (name: string) => INSIGHT_TOOLS.find((t) => t.name === name)!;

  it("refuses another organization", async () => {
    await expect(tool("track_record_publications").run(org, { organization: "other-org" })).rejects.toThrow("only read your own organization");
  });

  it("refuses when the agent cannot read the app in any brand, and hides the tool", async () => {
    expect(toolOffered(org, tool("promo_search"))).toBe(false);
    await expect(tool("promo_search").run(org, {})).rejects.toThrow("promo.read");
  });
});

describe("ticker_lookup", () => {
  const tool = () => INSIGHT_TOOLS.find((t) => t.name === "ticker_lookup")!;

  it("refuses something that is not a ticker", async () => {
    await expect(tool().run(platform, { symbol: "not a ticker!" })).rejects.toThrow("ticker");
  });

  it("searches trades, bios and Brain notes in one call (database)", async () => {
    const result = await tool().run(platform, { symbol: "zzqx", company: "Zzqx Holdings" });
    const data = result.data as { symbol: string; track_record: unknown[]; bios: unknown[]; claims: unknown[] };
    expect(data.symbol).toBe("ZZQX");
    expect(data.track_record).toEqual([]);
    expect(data.bios).toEqual([]);
    expect(Array.isArray(data.claims)).toBe(true);
  });
});

describe("Trading Scanner never teaches the Brain (Stephen, 2026-07-01)", () => {
  it("gives BrainChat no scanner tool", () => {
    expect(BRAINCHAT_AGENT_TOOLS.filter((name) => /scanner/i.test(name))).toEqual([]);
  });
});
