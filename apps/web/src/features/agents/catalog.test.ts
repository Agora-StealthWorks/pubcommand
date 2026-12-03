import { describe, expect, it } from "vitest";
import { levelAllows, TOOL_EFFECTS } from "@pubcommand/core";
import { levelToolMatrix, toolCatalog } from "./catalog";
import { allTools, toolAnnotations, toolModule, toolOffered } from "./tools";
import type { AgentContext } from "./context";

describe("toolCatalog (Console → AI Agents → Permissions)", () => {
  const catalog = toolCatalog();
  const byName = new Map(catalog.map((tool) => [tool.name, tool]));

  it("lists every registered tool once", () => {
    const names = [...new Set(allTools().map((tool) => tool.name))];
    expect(catalog.map((tool) => tool.name).sort()).toEqual(names.sort());
  });

  it("every tool declares an effect and a title", () => {
    for (const tool of allTools()) {
      expect(TOOL_EFFECTS, tool.name).toContain(tool.effect);
      expect(tool.title.trim().length, tool.name).toBeGreaterThan(2);
    }
  });

  it("every delete and admin tool takes a reason, and every delete tool says how to undo it", () => {
    for (const tool of allTools().filter((t) => t.effect === "delete" || t.effect === "admin")) {
      const properties = (tool.inputSchema as { properties?: Record<string, unknown> }).properties ?? {};
      expect(properties, tool.name).toHaveProperty("reason");
    }
    for (const tool of allTools().filter((t) => t.effect === "delete")) expect(tool.undo?.trim(), tool.name).toBeTruthy();
  });

  it("every delete and admin tool organizations get names its app (a Custom agent needs Manage there)", () => {
    for (const tool of catalog.filter((t) => t.organization && (t.effect === "delete" || t.effect === "admin"))) {
      const registered = allTools().find((t) => t.name === tool.name)!;
      expect(toolModule(registered), `${tool.name}: set its permission (or area) to its app`).toBeTruthy();
    }
  });

  it("refuses a delete or admin call without a reason before the tool runs", async () => {
    const tool = allTools().find((t) => t.name === "rename_organization")!;
    await expect(tool.run({} as AgentContext, { organization: "x", name: "y" })).rejects.toThrow(/reason is required/);
  });

  it("sends MCP annotations from the effect", () => {
    expect(toolAnnotations({ title: "T", effect: "read" })).toEqual({ title: "T", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false });
    expect(toolAnnotations({ title: "T", effect: "write" })).toMatchObject({ readOnlyHint: false, destructiveHint: false });
    expect(toolAnnotations({ title: "T", effect: "delete" })).toMatchObject({ readOnlyHint: false, destructiveHint: true });
    expect(toolAnnotations({ title: "T", effect: "admin" })).toMatchObject({ readOnlyHint: false, destructiveHint: true });
  });

  it("puts known tools at the right levels", () => {
    expect(byName.get("create_website_post")).toMatchObject({ effect: "write", organization: { minLevel: "org_editor", permissions: expect.arrayContaining(["websites.read", "websites.write"]) }, platform: null });
    expect(byName.get("rename_organization")).toMatchObject({ effect: "admin", organization: null, platform: { minLevel: "platform_admin" } });
    expect(byName.get("list_organizations")).toMatchObject({ effect: "read", organization: null, platform: { minLevel: "platform_viewer" } });
    expect(byName.get("search_brain")).toMatchObject({ effect: "read", organization: { minLevel: "org_viewer" }, platform: { minLevel: "platform_viewer" } });
    expect(byName.get("whoami")).toMatchObject({ organization: { minLevel: "org_viewer", permissions: [] }, platform: { minLevel: "platform_viewer" } });
    expect(byName.get("calendar_delete")).toMatchObject({ effect: "delete", organization: { minLevel: "org_admin" }, platform: { minLevel: "platform_admin" } });
    expect(byName.get("support_tutorial_create")).toMatchObject({ organization: null, platform: { minLevel: "platform_admin" } });
    for (const name of ["menu_set_order", "app_image_set", "app_card_update", "organization_logo_set"]) expect(byName.get(name)).toMatchObject({ organization: null, platform: { minLevel: "platform_admin" } });
    for (const name of ["menu_get", "organization_branding_get"]) expect(byName.get(name)).toMatchObject({ organization: null, platform: { minLevel: "platform_viewer" } });
    for (const name of ["submit_form", "save_funnel_editor", "add_funnel_image"]) expect(byName.get(name), name).toMatchObject({ organization: { minLevel: "org_editor" }, platform: { minLevel: "platform_editor" } });
    for (const name of ["create_publication", "update_guru"]) expect(byName.get(name), name).toMatchObject({ platform: { minLevel: "platform_admin" } });
    expect(byName.get("open_page")?.platform?.minLevel).toBe("platform_viewer");
  });

  it("finds the read permission an organization tool checks", () => {
    expect(byName.get("list_miniblogs")?.organization?.permissions).toContain("miniblog.read");
    expect(byName.get("save_brain_note")?.organization?.permissions).toEqual(expect.arrayContaining(["knowledge.read", "knowledge.write"]));
  });

  it("never offers a tool past its level (the gate in tools.ts)", () => {
    const fake = (scope: AgentContext["scope"], effects: AgentContext["effects"]) => ({ scope, effects, brands: [], subject: { entitledModuleIds: [] } }) as unknown as AgentContext;
    for (const level of ["platform_viewer", "platform_editor", "platform_admin"] as const) {
      const effects = TOOL_EFFECTS.filter((effect) => levelAllows(level, effect));
      for (const tool of allTools()) if (toolOffered(fake("platform", effects), tool)) expect(effects, `${level} ${tool.name}`).toContain(tool.effect);
    }
    expect(allTools().filter((tool) => toolOffered(fake("platform", []), tool))).toEqual([]);
  });

  it("picks up tools added later without a hand-written list", () => {
    const extra = toolCatalog([...allTools(), { name: "zz_new", title: "New", description: "", inputSchema: {}, effect: "admin", available: (ctx) => ctx.scope === "platform", run: async () => ({ data: null }) }]);
    expect(extra.find((tool) => tool.name === "zz_new")).toMatchObject({ platform: { minLevel: "platform_admin" }, organization: null });
  });

  // Every change to who gets which tool shows up here in review. Update with `vitest -u` on purpose.
  it("level × tool matrix", () => {
    expect(levelToolMatrix(catalog)).toMatchSnapshot();
  });
});
