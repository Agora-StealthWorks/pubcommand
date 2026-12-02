import { moduleRegistry } from "@pubcommand/modules";
import { describe, expect, it } from "vitest";
import { activeSubHref, sidebarItems } from "./org-nav-items";

const promos = moduleRegistry.getById("promo-studio")!;
const appHref = promos.nav[0]!.href;
const subnav = promos.nav.slice(1).map((item) => ({ label: item.label, href: item.href, match: item.match }));
const label = (pathname: string) => subnav.find((item) => item.href === activeSubHref(subnav, pathname))?.label ?? null;

describe("organization sidebar: Promos", () => {
  it("shows Promos with Promo Directory, Promo Analyzer and Promo Model, and no extra Overview", () => {
    expect(promos.name).toBe("Promos");
    expect(promos.id).toBe("promo-studio");
    expect(appHref).toBe("/promo-studio");
    expect(sidebarItems(appHref, subnav)).toEqual([
      { label: "Promo Directory", href: "/promo-studio" },
      { label: "Promo Analyzer", href: "/promo-studio/new" },
      { label: "Promo Model", href: "/promo-studio/model" },
    ]);
  });

  it("highlights the right sub-item for each promo page", () => {
    for (const path of ["/promo-studio", "/promo-studio/9b1c2d3e-0000-4000-8000-000000000000", "/promo-studio/abc/package/new", "/promo-studio/market/abc"]) {
      expect(label(path), path).toBe("Promo Directory");
    }
    for (const path of ["/promo-studio/new", "/promo-studio/copy-lab", "/promo-studio/copy-lab/x", "/promo-studio/performance", "/promo-studio/lessons", "/promo-studio/publishers", "/promo-studio/bulk", "/promo-studio/training"]) {
      expect(label(path), path).toBe("Promo Analyzer");
    }
    expect(label("/promo-studio/model")).toBe("Promo Model");
    expect(label("/websites")).toBeNull();
  });

  it("keeps Overview for other apps and the longest match for nested items", () => {
    const items = [
      { label: "Posts", href: "/websites/posts" },
      { label: "Add new post", href: "/websites/posts/new" },
    ];
    expect(sidebarItems("/websites", items)[0]).toEqual({ label: "Overview", href: "/websites" });
    expect(activeSubHref(items, "/websites/posts/new")).toBe("/websites/posts/new");
    expect(activeSubHref(items, "/websites/posts/123")).toBe("/websites/posts");
  });
});
