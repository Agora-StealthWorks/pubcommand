import { describe, expect, it } from "vitest";
import { toolCatalog } from "./catalog";
import { allTools } from "./tools";

describe("toolCatalog (Console → AI Agents → Permissions)", () => {
  const catalog = toolCatalog();
  const byName = new Map(catalog.map((tool) => [tool.name, tool]));

  it("lists every registered tool once", () => {
    const names = [...new Set(allTools().map((tool) => tool.name))];
    expect(catalog.map((tool) => tool.name).sort()).toEqual(names.sort());
  });

  it("puts known tools at the right levels", () => {
    expect(byName.get("create_website_post")).toMatchObject({ organization: { permissions: expect.arrayContaining(["websites.read", "websites.write"]) }, platform: null });
    expect(byName.get("rename_organization")).toMatchObject({ organization: null, platform: "admin" });
    expect(byName.get("list_organizations")).toMatchObject({ organization: null, platform: "read" });
    expect(byName.get("whoami")).toMatchObject({ organization: { permissions: [] }, platform: "read" });
    expect(byName.get("support_tutorial_create")).toMatchObject({ organization: null, platform: "admin" });
    for (const name of ["menu_set_order", "app_image_set", "app_card_update", "organization_logo_set"]) expect(byName.get(name)).toMatchObject({ organization: null, platform: "admin" });
    for (const name of ["menu_get", "organization_branding_get"]) expect(byName.get(name)).toMatchObject({ organization: null, platform: "read" });
  });

  it("finds the read permission an organization tool checks", () => {
    expect(byName.get("list_miniblogs")?.organization?.permissions).toContain("miniblog.read");
    expect(byName.get("save_brain_note")?.organization?.permissions).toEqual(expect.arrayContaining(["knowledge.read", "knowledge.write"]));
  });

  it("does not offer read-only platform agents tools that would refuse them", () => {
    for (const name of ["create_publication", "update_guru", "submit_form", "save_funnel_editor", "add_funnel_image"]) {
      expect(byName.get(name)?.platform, name).toBe("admin");
      expect(byName.get(name)?.organization, name).not.toBeNull();
    }
    expect(byName.get("open_page")?.platform).toBe("read");
  });

  it("picks up tools added later without a hand-written list", () => {
    const extra = toolCatalog([...allTools(), { name: "zz_new", title: "New", description: "", inputSchema: {}, readOnly: true, available: (ctx) => ctx.scope === "platform" && ctx.allowAdminActions, run: async () => ({ data: null }) }]);
    expect(extra.find((tool) => tool.name === "zz_new")).toMatchObject({ platform: "admin", organization: null });
  });
});
