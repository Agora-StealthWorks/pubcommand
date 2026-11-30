import { describe, expect, it } from "vitest";
import { ADMIN_NAV, adminGroupActive, adminLinkActive, adminPaletteItems, isAdminNavGroup, visibleAdminNav, type AdminNavGroup } from "./admin-nav";

const group = (id: string) => ADMIN_NAV.find((entry): entry is AdminNavGroup => isAdminNavGroup(entry) && entry.id === id)!;

describe("platform console sidebar", () => {
  it("has no Plans, Staff, App cards or top-level BrainChat entry", () => {
    const hrefs = ADMIN_NAV.flatMap((entry) => (isAdminNavGroup(entry) ? [] : [entry.href]));
    expect(hrefs).not.toContain("/plans");
    expect(hrefs).not.toContain("/staff");
    expect(hrefs).not.toContain("/app-cards");
    expect(hrefs).not.toContain("/brain/chat");
    expect(group("brain").children.map((child) => child.href)).toEqual(["/brain", "/brain/chat"]);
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

  it("shows Promo model to the staff who can see Reporting", () => {
    const hrefs = (role: "SUPER_ADMIN" | "OPS" | "SUPPORT" | "BILLING") => adminPaletteItems(visibleAdminNav(role)).map((item) => item.href);
    expect(hrefs("SUPER_ADMIN")).toContain("/promo-model");
    expect(hrefs("OPS")).toContain("/promo-model");
    expect(hrefs("SUPPORT")).not.toContain("/promo-model");
    expect(hrefs("BILLING")).not.toContain("/promo-model");
    const link = ADMIN_NAV.find((entry) => !isAdminNavGroup(entry) && entry.href === "/promo-model");
    expect(link && !isAdminNavGroup(link) && adminLinkActive("/promo-model/rules", link)).toBe(true);
  });

  it("drops a group whose sub-items are all hidden", () => {
    const billing = visibleAdminNav("BILLING");
    expect(billing.some((entry) => isAdminNavGroup(entry) && entry.id === "brain")).toBe(false);
  });

  it("marks the deepest matching page active and opens its group", () => {
    const brain = group("brain");
    const [main, chat] = brain.children;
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
});
