import { can, type AccessSubject } from "@pubcommand/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { makeAgentPass, readAgentPass } from "./assertion";
import { APP_TOOLS } from "./app-tools";
import { BROWSE_TOOLS, htmlFindings } from "./browse-tools";
import type { AgentContext } from "./context";
import { toolContent } from "./mcp";
import { agentPassFor, checkPath, checkViewPath, viewPathAllowed, type BridgeAgent } from "./page-bridge";
import { ToolError } from "./tool-kit";
import { toolsFor } from "./tools";
import { narrowSubject, readRoleSlug } from "./view-as";

const previous = process.env.AUTH_SECRET;
beforeAll(() => {
  process.env.AUTH_SECRET = "test-secret-for-agent-passes";
});
afterAll(() => {
  process.env.AUTH_SECRET = previous;
});

const PERMISSIONS = { "funnels.read": "funnels", "funnels.write": "funnels", "funnels.publish": "funnels", "forms.read": "forms", "forms.write": "forms", "billing.manage": "settings", "ghost.read": "ghost" };
const BRANDS = ["b1", "b2", null];

function fullSubject(): AccessSubject {
  return {
    userId: "agent-user",
    organizationId: "org",
    roleId: "platform-super-admin",
    membershipBrandId: null,
    membershipWorkspaceId: null,
    grants: ["funnels.read", "funnels.write", "funnels.publish", "forms.read", "forms.write", "billing.manage"].map((permission) => ({ permission, effect: "allow" as const, brandId: null, workspaceId: null, roleId: "platform-super-admin" })),
    exclusions: [{ permission: "forms.write", userId: null, roleId: null, brandId: "b2", workspaceId: null }],
    entitledModuleIds: ["funnels", "settings"],
    permissionModules: { ...PERMISSIONS, "ghost.read": "funnels" },
  };
}

function roleSubject(overrides: Partial<AccessSubject> = {}): AccessSubject {
  return {
    userId: "agent-user",
    organizationId: "org",
    roleId: "role-user",
    membershipBrandId: null,
    membershipWorkspaceId: null,
    // Grants the full subject does not have (ghost.read, under another module) and apps it is not entitled to (forms).
    grants: ["funnels.read", "forms.read", "forms.write", "ghost.read"].map((permission) => ({ permission, effect: "allow" as const, brandId: null, workspaceId: null, roleId: "role-user" })),
    exclusions: [],
    entitledModuleIds: ["funnels", "forms", "settings", "ghost"],
    permissionModules: PERMISSIONS,
    ...overrides,
  };
}

describe("viewing as a role only ever narrows access", () => {
  it("never allows what full access does not", () => {
    const full = fullSubject();
    const candidates = [roleSubject(), roleSubject({ membershipBrandId: "b1" }), roleSubject({ grants: [...roleSubject().grants, { permission: "billing.manage", effect: "deny", brandId: null, workspaceId: null, roleId: "role-user" }] })];
    for (const role of candidates) {
      const narrowed = narrowSubject(role, full)!;
      for (const permission of Object.keys(PERMISSIONS)) {
        for (const brandId of BRANDS) {
          const scope = { organizationId: "org", brandId };
          if (can(narrowed, permission, scope)) expect(can(full, permission, scope)).toBe(true);
        }
      }
    }
  });

  it("keeps the role's limits and the full subject's exclusions", () => {
    const narrowed = narrowSubject(roleSubject(), fullSubject())!;
    const scope = (brandId: string | null) => ({ organizationId: "org", brandId });
    expect(can(narrowed, "funnels.read", scope("b1"))).toBe(true);
    expect(can(narrowed, "funnels.write", scope("b1"))).toBe(false); // the role does not have it
    expect(can(narrowed, "forms.read", scope("b1"))).toBe(false); // forms is not entitled for full access
    expect(can(narrowed, "ghost.read", scope("b1"))).toBe(false); // mapped to another module than full access knows
    expect(narrowed.userId).toBe("agent-user");
    expect(narrowed.exclusions).toEqual(fullSubject().exclusions);
  });

  it("is nothing without both subjects, or across organizations", () => {
    expect(narrowSubject(null, fullSubject())).toBeNull();
    expect(narrowSubject(roleSubject(), null)).toBeNull();
    expect(narrowSubject(roleSubject({ organizationId: "other" }), fullSubject())).toBeNull();
  });

  it("reads role slugs", () => {
    expect(readRoleSlug(" Editor ")).toBe("editor");
    expect(readRoleSlug("drop table")).toBeNull();
    expect(readRoleSlug(5)).toBeNull();
  });
});

describe("read-only passes", () => {
  const base = { u: "user", o: "org", h: "console", a: "agent", t: "token", b: null, l: "platform_viewer" };

  it("carry the role only read-only, and always the level", () => {
    expect(readAgentPass(makeAgentPass({ ...base, r: "user", v: true }))).toMatchObject({ r: "user", v: true, l: "platform_viewer" });
    expect(readAgentPass(makeAgentPass({ ...base, r: "user" }))).toBeNull();
    expect(readAgentPass(makeAgentPass({ ...base, r: "", v: true }))).toBeNull();
    expect(readAgentPass(makeAgentPass({ ...base, l: "" }))).toBeNull();
  });

  it("the bridge makes viewing as a role read-only and sends the level, never full access", () => {
    const agent: BridgeAgent = { userId: "user", agentId: "agent", tokenId: "token", homeOrganizationId: "console", organizationId: "org", organizationSlug: "acme", brandId: null, level: "platform_admin", effects: ["read", "write", "delete", "admin"], anyBrand: true, role: "editor" };
    expect(readAgentPass(agentPassFor(agent))).toMatchObject({ l: "platform_admin", r: "editor", v: true });
    expect(readAgentPass(agentPassFor(agent))).not.toHaveProperty("s");
    expect(readAgentPass(agentPassFor({ ...agent, role: null, viewOnly: true }))).toMatchObject({ l: "platform_admin", v: true });
    expect(readAgentPass(agentPassFor({ ...agent, role: null }))?.v).toBeUndefined();
  });
});

describe("what read-only browsing may open", () => {
  it("views pages only blocked for using them, never sign-in, accounts, tokens or addresses that act", () => {
    for (const path of ["/agents", "/billing", "/settings/domains", "/l/launch", "/f/survey", "/b/blog/post", "/w/site/newsletters", "/support", "/whats-new", "/register"]) {
      expect(checkViewPath(path)).toBe(path);
    }
    for (const path of ["/login", "/logout", "/account", "/api/mcp", "/2fa", "/sites/org/x", "/p/cub/r/token", "/w/site/sign-in", "/w/site/sign-out", "/w/site/my/set-password", "/l/launch/unsubscribe", "/l/launch/optin", "/b/blog/px", "/b/blog/go/1", "/f/survey/submit", "/reset-password", "//evil.example.com", "funnels"]) {
      expect(() => checkViewPath(path)).toThrow(ToolError);
    }
    // Writing keeps the stricter list.
    expect(() => checkPath("/agents")).toThrow(ToolError);
    expect(viewPathAllowed("/_next/static/chunks/main.js")).toBe(true);
  });
});

const ctx = (scope: "organization" | "platform") =>
  ({
    scope,
    level: scope === "platform" ? "platform_viewer" : "org_viewer",
    effects: ["read"],
    allowAdminActions: false,
    organization: { id: "org", slug: "acme", name: "Acme" },
    origin: "http://acme.localhost",
    host: "acme.localhost",
    agent: { id: "agent", name: "Bot", platform: "claude", userId: "user", ownerUserId: "owner" },
    tokenId: "token",
    subject: fullSubject(),
    brands: [],
  }) as AgentContext;

describe("browse tools", () => {
  it("are for platform agents only", () => {
    const names = BROWSE_TOOLS.map((tool) => tool.name);
    expect(names).toEqual(["browse_page", "screenshot_page", "qa_page"]);
    const orgTools = toolsFor(ctx("organization")).map((tool) => tool.name);
    const platformTools = toolsFor(ctx("platform")).map((tool) => tool.name);
    for (const name of names) {
      expect(orgTools).not.toContain(name);
      expect(platformTools).toContain(name);
    }
    expect(BROWSE_TOOLS.every((tool) => tool.effect === "read")).toBe(true);
  });

  it("refuse organization agents even when called directly, and as_role on open_page", async () => {
    for (const tool of BROWSE_TOOLS) await expect(tool.run(ctx("organization"), { organization: "acme", path: "/" })).rejects.toThrow(ToolError);
    const openPage = APP_TOOLS.find((tool) => tool.name === "open_page")!;
    await expect(openPage.run(ctx("organization"), { path: "/funnels", as_role: "user" })).rejects.toThrow(/platform agents/);
  });

  it("never browse the admin console", async () => {
    await expect(BROWSE_TOOLS[0]!.run(ctx("platform"), { url: `http://admin.${process.env.ROOT_DOMAIN ?? "localhost"}/orgs` })).rejects.toThrow(/admin console/);
  });
});

describe("tool results", () => {
  it("carry images as MCP image content", () => {
    const result = toolContent({ path: "/" }, false, [{ data: "iVBOR", mimeType: "image/png" }]);
    expect(result.content).toEqual([
      { type: "text", text: JSON.stringify({ path: "/" }, null, 2) },
      { type: "image", data: "iVBOR", mimeType: "image/png" },
    ]);
  });
});

describe("qa checks", () => {
  it("find missing alt text, labels and headings", () => {
    const html = `<html><head><title>T</title></head><body><main>
      <img src="/a.png"><img src="/b.png" alt="">
      <label for="e">Email</label><input id="e" name="email"><input name="phone"><label><input name="name"></label><input type="hidden" name="x">
    </main></body></html>`;
    const result = htmlFindings(html);
    expect(result.imagesWithoutAlt).toEqual(["/a.png"]);
    expect(result.fieldsWithoutLabel).toEqual(["phone"]);
    expect(result.h1).toBe(0);
    expect(result.findings.map((f) => f.finding)).toEqual(expect.arrayContaining(["No <h1> heading.", "1 of 2 images have no alt text."]));
  });
});

describe("the screenshot browser's pass", () => {
  const req = (type: string, navigation = false, framed = false) => ({
    resourceType: () => type,
    isNavigationRequest: () => navigation,
    frame: () => ({ parentFrame: () => (framed ? {} : null) }),
  });
  it("goes only with the page itself and its static files, never with scripts' requests or framed pages", async () => {
    const { withPass } = await import("./browser");
    expect(withPass(req("document", true))).toBe(true);
    expect(withPass(req("stylesheet"))).toBe(true);
    expect(withPass(req("image"))).toBe(true);
    expect(withPass(req("fetch"))).toBe(false);
    expect(withPass(req("xhr"))).toBe(false);
    expect(withPass(req("document", true, true))).toBe(false);
    expect(withPass(req("other"))).toBe(false);
  });
});
