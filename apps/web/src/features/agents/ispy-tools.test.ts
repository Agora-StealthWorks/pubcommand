import { describe, expect, it } from "vitest";
import { strictSafeSchema } from "@pubcommand/ai";
import type { AgentContext } from "./context";
import { ISPY_TOOLS } from "./ispy-tools";
import { toolOffered } from "./tools";

function ctx(input: { scope: "organization" | "platform"; modules?: string[]; grants?: string[]; admin?: boolean }): AgentContext {
  return {
    scope: input.scope,
    allowAdminActions: input.admin ?? false,
    level: input.admin ? "platform_admin" : input.scope === "platform" ? "platform_viewer" : "custom",
    effects: input.admin || input.scope !== "platform" ? ["read", "write", "delete", "admin"] : ["read"],
    organization: { id: "00000000-0000-0000-0000-000000000001", slug: "acme", name: "Acme" },
    origin: "https://acme.example.com",
    host: "acme.example.com",
    agent: { id: "a", name: "Agent", platform: "claude", userId: "u", ownerUserId: "u" },
    tokenId: "t",
    brands: [{ id: "00000000-0000-0000-0000-000000000002", name: "Acme", slug: "acme" }],
    subject: { entitledModuleIds: input.modules ?? [], grants: (input.grants ?? []).map((permission) => ({ permission, scope: { kind: "organization" } })) } as unknown as AgentContext["subject"],
  } as AgentContext;
}

const names = (c: AgentContext) => ISPY_TOOLS.filter((t) => toolOffered(c, t)).map((t) => t.name);

describe("iSpy agent tools", () => {
  it("have unique names and are read-only except the console send", () => {
    const all = ISPY_TOOLS.map((t) => t.name);
    expect(new Set(all).size).toBe(all.length);
    expect(ISPY_TOOLS.filter((t) => t.effect !== "read").map((t) => t.name)).toEqual(["ispy_send_to_analyzer"]);
  });

  it("are hidden from organizations without iSpy", () => {
    expect(names(ctx({ scope: "organization", modules: ["knowledge"] }))).toEqual([]);
  });

  it("platform agents get the queue tools; only admin agents may send", () => {
    const readOnly = names(ctx({ scope: "platform" }));
    expect(readOnly).toContain("ispy_unsorted");
    expect(readOnly).toContain("ispy_list_candidates");
    expect(readOnly).not.toContain("ispy_send_to_analyzer");
    expect(names(ctx({ scope: "platform", admin: true }))).toContain("ispy_send_to_analyzer");
  });
});

describe("iSpy tools in BrainChat (strict tool use)", () => {
  it("send no value limits once made strict-safe (strict mode rejects minimum/maximum)", () => {
    const limits = /"(minimum|maximum|exclusiveMinimum|exclusiveMaximum|multipleOf|minLength|maxLength|maxItems|pattern)"/;
    for (const tool of ISPY_TOOLS) expect(JSON.stringify(strictSafeSchema(tool.inputSchema)), tool.name).not.toMatch(limits);
  });
});
