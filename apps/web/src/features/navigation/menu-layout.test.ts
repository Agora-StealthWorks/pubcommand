import { describe, expect, it } from "vitest";
import { applyMenuLayout, menuEditorSections, parseMenuLayout } from "./menu-layout";

const ORDER = ["Pinned", "Copy", "Research", "More apps"];
const apps = [
  { moduleId: "editorial", category: "Pinned" },
  { moduleId: "promo-studio", category: "Copy" },
  { moduleId: "research", category: "Copy" },
  { moduleId: "knowledge", category: "Research" },
  { moduleId: "wiki", category: "Research" },
];
const ids = (sections: { category: string; apps: { moduleId: string }[] }[]) => sections.map((section) => [section.category, section.apps.map((app) => app.moduleId)]);

describe("sidebar menu layout", () => {
  it("keeps the built-in order with no saved layout", () => {
    expect(ids(applyMenuLayout(apps, ORDER, null))).toEqual([
      ["Pinned", ["editorial"]],
      ["Copy", ["promo-studio", "research"]],
      ["Research", ["knowledge", "wiki"]],
    ]);
  });

  it("reorders sections and moves apps between sections", () => {
    const layout = parseMenuLayout({
      sections: [
        { id: "Research", apps: ["wiki", "promo-studio", "knowledge"] },
        { id: "Pinned", apps: ["editorial"] },
      ],
    });
    expect(ids(applyMenuLayout(apps, ORDER, layout))).toEqual([
      ["Research", ["wiki", "promo-studio", "knowledge"]],
      ["Pinned", ["editorial"]],
      // Not in the saved layout: built-in place, after the saved sections.
      ["Copy", ["research"]],
    ]);
  });

  it("ignores unknown sections and apps the person cannot see", () => {
    const layout = parseMenuLayout({ sections: [{ id: "Gone", apps: ["wiki"] }, { id: "Copy", apps: ["missing", "research"] }] });
    expect(ids(applyMenuLayout(apps, ORDER, layout))).toEqual([
      ["Copy", ["research", "promo-studio"]],
      ["Pinned", ["editorial"]],
      ["Research", ["knowledge", "wiki"]],
    ]);
  });

  it("rejects malformed values and duplicate apps", () => {
    expect(parseMenuLayout(null)).toBeNull();
    expect(parseMenuLayout({ sections: "no" })).toBeNull();
    expect(parseMenuLayout({ sections: [{ id: "A", apps: ["x", "x"] }, { id: "B", apps: ["x", 3] }, { id: "<script>", apps: [] }] })).toEqual({
      sections: [
        { id: "A", apps: ["x"] },
        { id: "B", apps: [] },
      ],
    });
  });

  it("shows every section, empty ones too, in the editor", () => {
    expect(ids(menuEditorSections(apps, ORDER, null)).map(([category]) => category)).toEqual(ORDER);
  });
});

describe("menu icon URLs", async () => {
  const { navIconImages } = await import("@/lib/apps");
  it("gives each uploaded theme its URL and null otherwise", () => {
    expect(navIconImages("knowledge", null)).toEqual({ light: null, dark: null });
    expect(navIconImages("knowledge", { name: null, onDashboard: null, position: null, imageVersion: null, iconLightVersion: 5, iconDarkVersion: null })).toEqual({
      light: "/api/app-cards/knowledge/icon/light?v=5",
      dark: null,
    });
  });
});

describe("renamed sections", () => {
  it("uses a saved section name and keeps the built-in name otherwise", () => {
    const layout = parseMenuLayout({ sections: [{ id: "Copy", apps: [], label: "  Copy   desk " }, { id: "Research", apps: [], label: "Research" }] });
    expect(layout?.sections).toEqual([
      { id: "Copy", apps: [], label: "Copy desk" },
      { id: "Research", apps: [] },
    ]);
    const labels = applyMenuLayout(apps, ORDER, layout).map((section) => section.label);
    expect(labels).toEqual(["Copy desk", "Research", "Pinned"]);
  });
});
