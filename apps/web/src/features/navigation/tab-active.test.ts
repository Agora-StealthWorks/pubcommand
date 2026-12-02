import { describe, expect, it } from "vitest";
import { appPath, tabActive } from "./tab-active";

const reporting = [{ href: "/reporting" }, { href: "/reporting/pub-size" }];

describe("tabActive", () => {
  it("highlights only the longest matching tab in a group", () => {
    expect(tabActive("/reporting/pub-size", null, { href: "/reporting/pub-size", group: reporting })).toBe(true);
    expect(tabActive("/reporting/pub-size", null, { href: "/reporting", group: reporting })).toBe(false);
    expect(tabActive("/reporting", null, { href: "/reporting", group: reporting })).toBe(true);
    expect(tabActive("/reporting/something-else", null, { href: "/reporting", group: reporting })).toBe(true);
  });

  it("matches on the app path behind a /sites rewrite", () => {
    expect(appPath("/sites/org/mta/reporting/pub-size/")).toBe("/reporting/pub-size");
    expect(appPath("/sites/admin")).toBe("/");
    expect(tabActive("/sites/org/mta/reporting/pub-size", null, { href: "/reporting/pub-size", group: reporting })).toBe(true);
  });

  it("gives a sub-page with no tab of its own to its parent tab", () => {
    const publications = [{ href: "/publications" }, { href: "/publications/brands" }];
    expect(tabActive("/publications/publishers/42", null, { href: "/publications", group: publications })).toBe(true);
    expect(tabActive("/publications/brands/7", null, { href: "/publications", group: publications })).toBe(false);
  });

  it("does not treat a longer word as a sub-page", () => {
    expect(tabActive("/reportingx", null, { href: "/reporting" })).toBe(false);
  });

  it("supports extra prefixes, exact paths and query rules", () => {
    const editorial = [{ href: "/editorial", match: ["/editorial/events"] }, { href: "/editorial/calendar" }];
    expect(tabActive("/editorial/events/1", null, { href: "/editorial", group: editorial })).toBe(true);
    expect(tabActive("/knowledge/new", null, { href: "/knowledge", exact: true })).toBe(false);
    const folder = new URLSearchParams("folder=Ops");
    expect(tabActive("/knowledge", folder, { href: "/knowledge", exact: true, query: { folder: null } })).toBe(false);
    expect(tabActive("/knowledge", folder, { href: "/knowledge?folder=Ops", exact: true, query: { folder: "Ops" } })).toBe(true);
    expect(tabActive("/knowledge", null, { href: "/knowledge", exact: true, query: { folder: null } })).toBe(true);
  });
});
