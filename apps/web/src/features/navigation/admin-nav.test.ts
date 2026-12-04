import { describe, expect, it } from "vitest";
import { ADMIN_NAV, adminGroupActive, adminLinkActive, adminPaletteItems, isAdminNavGroup, movedAdminPath, parseAdminMenuLayout, visibleAdminNav, type AdminNavGroup } from "./admin-nav";

const group = (id: string) => ADMIN_NAV.find((entry): entry is AdminNavGroup => isAdminNavGroup(entry) && entry.id === id)!;

describe("platform console sidebar", () => {
  it("has no Plans, Staff, App cards or top-level BrainChat entry", () => {
    const hrefs = ADMIN_NAV.flatMap((entry) => (isAdminNavGroup(entry) ? [] : [entry.href]));
    expect(hrefs).not.toContain("/plans");
    expect(hrefs).not.toContain("/staff");
    expect(hrefs).not.toContain("/app-cards");
    expect(hrefs).not.toContain("/brain/chat");
    expect(group("brain").children.map((child) => child.href)).toEqual(["/brain", "/brain/map", "/brain/chat"]);
  });

  it("puts Admin Settings at the bottom of the menu", () => {
    const last = ADMIN_NAV[ADMIN_NAV.length - 1]!;
    expect(isAdminNavGroup(last) && last.id).toBe("platform");
  });

  it("shows super admins everything and hides super-admin-only pages from other roles", () => {
    const all = adminPaletteItems(visibleAdminNav("SUPER_ADMIN")).map((item) => item.href);
    expect(all).toEqual(expect.arrayContaining(["/apps", "/roles", "/agents", "/emails", "/usage", "/changelog", "/support", "/platform"]));
    const ops = adminPaletteItems(visibleAdminNav("OPS")).map((item) => item.href);
    expect(ops).not.toContain("/roles");
    expect(ops).not.toContain("/agents");
    expect(ops).not.toContain("/emails");
    expect(ops).toContain("/apps");
    expect(ops).toContain("/usage");
  });

  it("shows Promo Model to the staff who can see Reporting", () => {
    const hrefs = (role: "SUPER_ADMIN" | "OPS" | "SUPPORT" | "BILLING") => adminPaletteItems(visibleAdminNav(role)).map((item) => item.href);
    expect(hrefs("SUPER_ADMIN")).toContain("/promo-model");
    expect(hrefs("OPS")).toContain("/promo-model");
    expect(hrefs("SUPPORT")).not.toContain("/promo-model");
    expect(hrefs("BILLING")).not.toContain("/promo-model");
    expect(hrefs("SUPER_ADMIN")).toContain("/promo-projects");
    expect(hrefs("OPS")).not.toContain("/promo-projects");
  });

  it("puts Promo Directory, Promo Analyzer and Promo Model under one Promos group", () => {
    const promos = group("promos");
    expect(promos.label).toBe("Promos");
    expect(promos.children.map((child) => [child.label, child.href])).toEqual([
      ["Promo Directory", "/promo-studio"],
      ["Promo Analyzer", "/promo-studio/new"],
      ["Promo Model", "/promo-model"],
      ["Promo projects", "/promo-projects"],
    ]);
    const tops = ADMIN_NAV.flatMap((entry) => (isAdminNavGroup(entry) ? [] : [entry.href]));
    expect(tops).not.toContain("/promo-studio");
    expect(tops).not.toContain("/promo-model");
    expect(adminPaletteItems([promos]).map((item) => item.label)).toEqual(["Promos › Promo Directory", "Promos › Promo Analyzer", "Promos › Promo Model", "Promos › Promo projects"]);
  });

  it("highlights the right Promos sub-item for each page", () => {
    const promos = group("promos");
    const active = (pathname: string) => promos.children.filter((child) => adminLinkActive(pathname, child, promos.children)).map((child) => child.label);
    for (const path of ["/promo-studio", "/promo-studio/9b1c2d3e-0000-4000-8000-000000000000", "/promo-studio/abc/package/new", "/promo-studio/market/abc"]) {
      expect(active(path), path).toEqual(["Promo Directory"]);
    }
    for (const path of ["/promo-studio/new", "/promo-studio/copy-lab", "/promo-studio/copy-lab/x", "/promo-studio/performance", "/promo-studio/lessons", "/promo-studio/publishers", "/promo-studio/bulk", "/promo-studio/training"]) {
      expect(active(path), path).toEqual(["Promo Analyzer"]);
    }
    for (const path of ["/promo-model", "/promo-model/rules", "/promo-model/duplicates", "/promo-studio/model"]) {
      expect(active(path), path).toEqual(["Promo Model"]);
    }
    expect(adminGroupActive("/reporting", promos)).toBe(false);
    // The Promos group needs manageBrain or viewReporting: Billing sees none of it.
    expect(visibleAdminNav("BILLING").some((entry) => isAdminNavGroup(entry) && entry.id === "promos")).toBe(false);
  });

  it("has a top-level Publications group (the registry) with the iSpy registry pages' permission", () => {
    const pubs = group("publications");
    expect(pubs.label).toBe("Publications");
    expect(pubs.children.map((child) => [child.label, child.href])).toEqual([
      ["Publishers", "/publications"],
      ["Brands", "/publications/brands"],
      ["Publications", "/publications/publications"],
      ["Gurus", "/publications/gurus"],
      ["Unlinked promo fields", "/publications/unlinked"],
      ["Manage", "/publications/manage"],
    ]);
    const active = (pathname: string) => pubs.children.filter((child) => adminLinkActive(pathname, child, pubs.children)).map((child) => child.label);
    expect(active("/publications")).toEqual(["Publishers"]);
    expect(active("/publications/publishers/x")).toEqual(["Publishers"]);
    expect(active("/publications/unlinked")).toEqual(["Unlinked promo fields"]);
    expect(active("/publications/gurus")).toEqual(["Gurus"]);
    expect(active("/publications/gurus/x")).toEqual(["Gurus"]);
    expect(active("/publications/publications/x")).toEqual(["Publications"]);
    expect(active("/publications/manage/gurus")).toEqual(["Manage"]);
    expect(adminGroupActive("/ispy/inboxes", pubs)).toBe(false);
    const hrefs = (role: "SUPER_ADMIN" | "BILLING") => adminPaletteItems(visibleAdminNav(role)).map((item) => item.href);
    expect(hrefs("SUPER_ADMIN")).toEqual(expect.arrayContaining(["/publications", "/publications/gurus", "/ispy"]));
    // Same permission as iSpy: whoever sees iSpy sees Publications.
    for (const role of ["SUPER_ADMIN", "OPS", "SUPPORT", "BILLING"] as const) {
      const visible = adminPaletteItems(visibleAdminNav(role)).map((item) => item.href);
      expect(visible.includes("/publications"), role).toBe(visible.includes("/ispy"));
    }
  });

  it("sends the old iSpy registry pages to Publications, keeping the query", () => {
    expect(movedAdminPath("/ispy/publications")).toBe("/publications");
    expect(movedAdminPath("/ispy/publications/", "?feed=HEALTH&q=x")).toBe("/publications?feed=HEALTH&q=x");
    expect(movedAdminPath("/ispy/gurus", "feed=FINPUB")).toBe("/publications/gurus?feed=FINPUB");
    expect(movedAdminPath("/ispy/inboxes")).toBeNull();
  });

  it("drops a group whose sub-items are all hidden", () => {
    const billing = visibleAdminNav("BILLING");
    expect(billing.some((entry) => isAdminNavGroup(entry) && entry.id === "brain")).toBe(false);
  });

  it("marks the deepest matching page active and opens its group", () => {
    const brain = group("brain");
    const [main, map, chat] = brain.children;
    expect(adminLinkActive("/brain/map", map!, brain.children)).toBe(true);
    expect(adminLinkActive("/brain/map", main!, brain.children)).toBe(false);
    expect(adminLinkActive("/brain/chat/abc", chat!, brain.children)).toBe(true);
    expect(adminLinkActive("/brain/chat/abc", main!, brain.children)).toBe(false);
    expect(adminLinkActive("/brain/ops", main!, brain.children)).toBe(true);
    expect(adminGroupActive("/audit", group("platform"))).toBe(true);
    expect(adminGroupActive("/orgs", group("platform"))).toBe(false);
  });

  it("names grouped pages after their group in the palette", () => {
    const labels = adminPaletteItems(visibleAdminNav("SUPER_ADMIN")).map((item) => item.label);
    expect(labels).toContain("Master Brain › BrainChat");
    expect(labels).toContain("Admin Settings");
    expect(labels).toContain("Admin Settings › Emails");
  });

  it("groups iSpy as Inbox, Lists and Settings, and keeps a saved place of the old iSpy link", () => {
    const ispy = ADMIN_NAV.find((e): e is AdminNavGroup => isAdminNavGroup(e) && e.id === "ispy")!;
    expect(ispy.children.map((c) => c.label)).toEqual(["Inbox", "Lists", "Settings"]);
    const active = (pathname: string) => ispy.children.filter((c) => adminLinkActive(pathname, c, ispy.children)).map((c) => c.label);
    expect(active("/ispy/inbox")).toEqual(["Inbox"]);
    expect(active("/ispy/lists")).toEqual(["Lists"]);
    expect(active("/ispy")).toEqual(["Settings"]);
    expect(active("/ispy/inboxes")).toEqual(["Settings"]);
    expect(active("/ispy/mail/x")).toEqual(["Settings"]);
    expect(parseAdminMenuLayout({ order: ["/orgs", "/ispy"], children: {} })?.order).toEqual(["/orgs", "group:ispy"]);
  });
});
