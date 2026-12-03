import { describe, expect, it } from "vitest";
import { ADMIN_NAV, adminEntryKey, applyAdminMenuLayout, isAdminNavGroup, parseAdminMenuLayout, type AdminNavGroup } from "./admin-nav";

const keys = () => ADMIN_NAV.map(adminEntryKey);
const group = (entries: ReturnType<typeof applyAdminMenuLayout>, id: string) => entries.find((entry) => isAdminNavGroup(entry) && entry.id === id) as AdminNavGroup;

describe("console menu order", () => {
  it("has Pub Size under Sales, then Mailings, in Reporting", () => {
    expect(group(ADMIN_NAV, "reporting").children.map((child) => child.label)).toEqual(["Sales", "Pub Size", "Mailings", "Sources"]);
  });

  it("keeps the built-in order with no saved layout", () => {
    expect(applyAdminMenuLayout(null).map(adminEntryKey)).toEqual(keys());
  });

  it("moves saved entries first and pages within their group; the rest keep their place", () => {
    const layout = parseAdminMenuLayout({ order: ["group:reporting", "/domains", "nope"], children: { reporting: ["/reporting/publications"] } });
    const entries = applyAdminMenuLayout(layout);
    expect(entries.slice(0, 2).map(adminEntryKey)).toEqual(["group:reporting", "/domains"]);
    expect(entries.map(adminEntryKey).sort()).toEqual(keys().sort());
    expect(group(entries, "reporting").children.map((child) => child.href)).toEqual(["/reporting/publications", "/reporting", "/reporting/mailings", "/reporting/sources"]);
  });

  it("rejects malformed values", () => {
    expect(parseAdminMenuLayout(null)).toBeNull();
    expect(parseAdminMenuLayout({ order: "x" })).toBeNull();
    expect(parseAdminMenuLayout({ order: ["/a", "/a", 3, "<b>"], children: { g: ["/x", "/x"] } })).toEqual({ order: ["/a"], children: { g: ["/x"] } });
  });
});

describe("renamed console entries", () => {
  it("renames groups and pages and keeps the rest", () => {
    const layout = parseAdminMenuLayout({ order: [], children: {}, labels: { "group:reporting": "Numbers", "/reporting/publications": " List  sizes ", "/x": "" } });
    expect(layout?.labels).toEqual({ "group:reporting": "Numbers", "/reporting/publications": "List sizes" });
    const reporting = group(applyAdminMenuLayout(layout), "reporting");
    expect(reporting.label).toBe("Numbers");
    expect(reporting.children.map((child) => child.label)).toEqual(["Sales", "List sizes", "Mailings", "Sources"]);
    expect(group(applyAdminMenuLayout(layout), "brain").label).toBe("Master Brain");
  });
});

describe("console menu icons", async () => {
  const { adminIconId, adminIconItems } = await import("./admin-nav");
  it("keeps icons off unless switched on, and gives every entry and page a plain icon id", () => {
    expect(parseAdminMenuLayout({ order: [], children: {} })?.showIcons).toBeUndefined();
    expect(parseAdminMenuLayout({ order: [], children: {}, showIcons: true })?.showIcons).toBe(true);
    expect(adminIconId("group:reporting")).toBe("admin-group-reporting");
    expect(adminIconId("/reporting/publications")).toBe("admin-reporting-publications");
    const ids = adminIconItems().map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every((id) => /^[a-z0-9-]{1,64}$/.test(id))).toBe(true);
  });
});
