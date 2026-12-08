import { describe, expect, it } from "vitest";
import { PRODUCT_MODULE_IDS, moduleRegistry } from "./index";

describe("module registry", () => {
  it("loads the example stub, the product modules, and settings", () => {
    const ids = moduleRegistry.all().map((manifest) => manifest.id);
    expect(ids).toEqual([
      "example",
      "knowledge",
      "editorial",
      "performance",
      "reporting",
      "promo-studio",
      "research",
      "copy-tools",
      "aggregator",
      "intel",
      "vidripper",
      "forms",
      "charts",
      "funnels",
      "miniblog",
      "websites",
      "rooms",
      "pubsetup",
      "wiki",
      "testimonials",
      "support",
      "settings",
    ]);
    for (const id of PRODUCT_MODULE_IDS) {
      expect(moduleRegistry.getBySlug(id)?.planEntitlement).toBe(id);
    }
    expect(moduleRegistry.permissionModules()["promo.approve"]).toBe("promo-studio");
    expect(moduleRegistry.permissionModules()["forms.export"]).toBe("forms");
    expect(moduleRegistry.permissionModules()["funnels.publish"]).toBe("funnels");
    expect(moduleRegistry.permissionModules()["miniblog.publish"]).toBe("miniblog");
    expect(moduleRegistry.permissionModules()["pubsetup.manage"]).toBe("pubsetup");
    expect(moduleRegistry.permissionModules()["wiki.read"]).toBe("wiki");
    expect(moduleRegistry.permissionModules()["testimonials.approve"]).toBe("testimonials");
    expect(moduleRegistry.getById("wiki")?.nav[0]?.href).toBe("/wiki");
    expect(moduleRegistry.getById("vidripper")?.nav[0]?.href).toBe("/vidripper");
    expect(moduleRegistry.permissionModules()["vidripper.write"]).toBe("vidripper");
    expect(moduleRegistry.permissionModules()["support.publish"]).toBe("support");
    expect(moduleRegistry.getById("support")?.nav[0]?.href).toBe("/support");
    expect(moduleRegistry.getById("pubsetup")?.nav[0]?.href).toBe("/settings/publication-setup");
    expect(moduleRegistry.getById("miniblog")?.nav[0]?.href).toBe("/mini-blog");
    expect(moduleRegistry.permissionModules()["websites.members"]).toBe("websites");
    expect(moduleRegistry.getById("websites")?.nav[0]?.href).toBe("/websites");
    expect(moduleRegistry.getById("rooms")?.nav[0]?.href).toBe("/rooms");
    expect(moduleRegistry.permissionModules()["rooms.live"]).toBe("rooms");
    expect(moduleRegistry.jobs().some((job) => job.name === "example.ping")).toBe(true);
  });
});
