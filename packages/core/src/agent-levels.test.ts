import { describe, expect, it } from "vitest";
import {
  AGENT_LEVELS,
  AGENT_NEVER_PERMISSIONS,
  ORG_LEVELS,
  TOOL_EFFECTS,
  agentAllowsIn,
  agentEffects,
  agentLevelPermissions,
  customEffects,
  isPlatformLevel,
  levelAllows,
  minimumLevel,
  orgAppLevelFor,
  parseCustomAccess,
  type AgentLevel,
} from "./agent-levels";
import { classifyPermissions } from "./member-access";
import type { ModuleManifest } from "./modules";

function manifest(id: string, permissions: ModuleManifest["permissions"]): ModuleManifest {
  return { id, slug: id, name: id, description: "", nav: [], routes: [], permissions, events: [], jobs: [], settingsSchema: {}, planEntitlement: id };
}

const classified = classifyPermissions([
  manifest("websites", [
    { key: "websites.read", description: "" },
    { key: "websites.write", description: "" },
    { key: "websites.publish", description: "" },
    { key: "websites.settings", description: "", access: "admin" },
  ]),
  manifest("miniblog", [
    { key: "miniblog.read", description: "" },
    { key: "miniblog.write", description: "" },
    { key: "miniblog.manage", description: "", access: "admin" },
  ]),
  manifest("odd", [
    { key: "odd.read", description: "" },
    // Classified as write by its name, but *.manage is admin-class for agents.
    { key: "odd.manage", description: "" },
  ]),
  manifest("settings", [
    { key: "settings.manage", description: "", access: "admin" },
    { key: "settings.users.manage", description: "", access: "admin" },
    { key: "settings.roles.manage", description: "", access: "admin" },
    { key: "settings.modules.manage", description: "", access: "admin" },
    { key: "agents.manage", description: "", access: "admin" },
    { key: "domains.manage", description: "", access: "admin" },
  ]),
]);

const perms = (level: AgentLevel, extra: Partial<Parameters<typeof agentLevelPermissions>[0]> = {}) =>
  agentLevelPermissions({ level, scope: isPlatformLevel(level) ? "platform" : "organization", classified, ...extra });

describe("agent levels", () => {
  it("defines seven levels, with org pickers never showing a platform level", () => {
    expect(AGENT_LEVELS.map((level) => level.id)).toEqual(["org_viewer", "org_editor", "org_admin", "platform_viewer", "platform_editor", "platform_admin", "custom"]);
    expect(ORG_LEVELS.some((level) => isPlatformLevel(level))).toBe(false);
    for (const level of AGENT_LEVELS) expect(level.description.length).toBeGreaterThan(20);
  });

  it("allows effects by level: viewers read, editors write, admins everything", () => {
    for (const level of ["org_viewer", "platform_viewer"] as const) expect(TOOL_EFFECTS.filter((effect) => levelAllows(level, effect))).toEqual(["read"]);
    for (const level of ["org_editor", "platform_editor"] as const) expect(TOOL_EFFECTS.filter((effect) => levelAllows(level, effect))).toEqual(["read", "write"]);
    for (const level of ["org_admin", "platform_admin"] as const) expect(TOOL_EFFECTS.filter((effect) => levelAllows(level, effect))).toEqual([...TOOL_EFFECTS]);
    expect(minimumLevel("write", "org")).toBe("org_editor");
    expect(minimumLevel("delete", "platform")).toBe("platform_admin");
    expect(orgAppLevelFor("org_editor")).toBe("EDIT");
    expect(orgAppLevelFor("custom")).toBeNull();
  });

  it("works out Custom effects from its access", () => {
    expect(customEffects("organization", { apps: { websites: "VIEW" } })).toEqual(["read"]);
    expect(customEffects("organization", { apps: { websites: "EDIT" } })).toEqual(["read", "write"]);
    expect(customEffects("organization", { apps: { websites: "MANAGE" } })).toEqual([...TOOL_EFFECTS]);
    expect(customEffects("platform", { platform: ["write"] })).toEqual(["read", "write"]);
    expect(customEffects("platform", null)).toEqual(["read"]);
    expect(levelAllows("custom", "write", { scope: "platform", access: { platform: ["admin"] } })).toBe(false);
    // Migrated agents keep their role: the role's permissions decide.
    expect(agentEffects({ level: "custom", scope: "organization", accessFromRole: true })).toEqual([...TOOL_EFFECTS]);
  });

  it("cleans stored custom access", () => {
    expect(parseCustomAccess({ apps: { websites: "EDIT", bad: "OWNER", "Bad Id": "VIEW" }, platform: ["read", "write", "nope", "write"] })).toEqual({ apps: { websites: "EDIT" }, platform: ["read", "write"] });
    expect(parseCustomAccess("nope")).toEqual({});
    expect(parseCustomAccess(null)).toEqual({});
  });

  it("builds org permissions per level, never the always-blocked keys", () => {
    expect(perms("org_viewer")).toEqual(["miniblog.read", "odd.read", "websites.read"]);
    expect(perms("org_editor")).toEqual(["miniblog.read", "miniblog.write", "odd.read", "websites.publish", "websites.read", "websites.write"]);
    const admin = perms("org_admin");
    expect(admin).toEqual(expect.arrayContaining(["websites.settings", "miniblog.manage", "odd.manage", "settings.manage", "settings.modules.manage"]));
    for (const key of AGENT_NEVER_PERMISSIONS) expect(admin).not.toContain(key);
    expect(perms("platform_admin")).toEqual(admin);
    expect(perms("platform_editor")).toEqual(perms("org_editor"));
  });

  it("never lets a level exceed its effects", () => {
    const writeKeys = new Set(classified.filter((p) => p.access !== "read").map((p) => p.key));
    const adminKeys = new Set(classified.filter((p) => p.access === "admin" || p.key.endsWith(".manage")).map((p) => p.key));
    for (const level of ["org_viewer", "platform_viewer"] as const) expect(perms(level).filter((key) => writeKeys.has(key))).toEqual([]);
    for (const level of ["org_editor", "platform_editor"] as const) expect(perms(level).filter((key) => adminKeys.has(key))).toEqual([]);
  });

  it("limits Custom to its apps and never above Admin", () => {
    expect(perms("custom", { customAccess: { apps: { websites: "EDIT" } } })).toEqual(["websites.publish", "websites.read", "websites.write"]);
    const everything = perms("custom", { customAccess: { apps: Object.fromEntries(classified.map((p) => [p.moduleId, "MANAGE" as const])) } });
    const admin = new Set(perms("org_admin"));
    expect(everything.every((key) => admin.has(key))).toBe(true);
    expect(perms("custom", { customAccess: {} })).toEqual([]);
    // A platform Custom agent maps its platform effects to an app level.
    expect(perms("custom", { scope: "platform", customAccess: { platform: ["write"] } })).toEqual(perms("org_editor"));
    expect(perms("custom", { scope: "platform", customAccess: null })).toEqual(perms("org_viewer"));
  });

  it("only covers the apps it is given", () => {
    expect(perms("org_admin", { moduleIds: ["websites"] })).toEqual(["websites.publish", "websites.read", "websites.settings", "websites.write"]);
  });
});

describe("agentAllowsIn (a Custom agent's deletes and admin changes stay in the apps it manages)", () => {
  const custom = { level: "custom" as const, scope: "organization" as const, customAccess: { apps: { charts: "MANAGE" as const, editorial: "EDIT" as const } } };

  it("needs MANAGE on the action's own app for delete and admin", () => {
    expect(agentAllowsIn(custom, "delete", "charts")).toBe(true);
    expect(agentAllowsIn(custom, "admin", "charts")).toBe(true);
    expect(agentAllowsIn(custom, "delete", "editorial")).toBe(false);
    expect(agentAllowsIn(custom, "admin", "editorial")).toBe(false);
    expect(agentAllowsIn(custom, "delete", null)).toBe(false);
    expect(agentAllowsIn(custom, "write", "editorial")).toBe(true);
  });

  it("leaves levels, platform Custom and role-kept agents as they were", () => {
    expect(agentAllowsIn({ level: "org_admin", scope: "organization" }, "delete", null)).toBe(true);
    expect(agentAllowsIn({ level: "org_editor", scope: "organization" }, "delete", "charts")).toBe(false);
    expect(agentAllowsIn({ level: "custom", scope: "organization", accessFromRole: true }, "delete", "editorial")).toBe(true);
    expect(agentAllowsIn({ level: "custom", scope: "platform", customAccess: { platform: ["delete"] } }, "delete", "editorial")).toBe(true);
  });
});
