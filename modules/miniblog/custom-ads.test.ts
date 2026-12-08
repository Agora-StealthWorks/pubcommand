import { describe, expect, it } from "vitest";
import { acceptAdChoice, adChoiceOptions, parseAdChoice, resolveAd, resolvedAdLinks } from "./ads";
import { DEFAULT_AD_STYLE, customAdImages, customAdLinks, customAdSummary, hasContent, libraryAdStats, newLibraryId, parseAdLibrary, parseBottomPosition, parseCustomAd, type LibraryAd } from "./custom-ads";

const IMG = "11111111-2222-4333-8444-555555555555";
const CODES = [{ id: "taboola", name: "Taboola", network: "taboola" as const, code: "<div></div>" }];

describe("custom ads", () => {
  it("parses a space ad and drops unsafe links and image ids", () => {
    expect(parseCustomAd({ type: "space", headline: "  Just 15   days ", imageId: IMG, text: "Read\r\nthis", link: "javascript:alert(1)", button: " Watch " })).toEqual({
      type: "space",
      headline: "Just 15 days",
      imageId: IMG,
      text: "Read\nthis",
      link: null,
      button: "Watch",
      layout: "top",
      ...DEFAULT_AD_STYLE,
    });
    expect(parseCustomAd({ type: "stack", header: "h", items: [], align: "center", headlineSize: "99", textSize: 15.4 })).toMatchObject({ align: "center", headlineSize: 48, textSize: 15 });
    expect(parseCustomAd({ type: "space", headline: "x", align: "justify;", headlineSize: "big" })).toMatchObject({ align: "left", headlineSize: null, textSize: null });
    expect(parseCustomAd({ type: "space", headline: "x", layout: "side", bg: "#AABBCC", border: "red;x:url(y)", linkColor: "#0A7C2F" })).toMatchObject({ layout: "side", bg: "#aabbcc", border: null, linkColor: "#0a7c2f" });
    expect(parseCustomAd({ type: "stack", header: "h", items: [], bg: "#ffffff", border: "#000000" })).toMatchObject({ bg: "#ffffff", border: "#000000" });
    expect(parseCustomAd({ type: "space", headline: "x", imageId: "../etc", link: "https://ok.test/a" })).toMatchObject({ imageId: null, link: "https://ok.test/a", button: null });
    expect(parseCustomAd({ type: "banner" })).toBeNull();
    expect(parseCustomAd([])).toBeNull();
  });

  it("keeps up to four non-empty stack items", () => {
    const item = (n: number) => ({ headline: `H${n}`, imageId: null, text: "", link: `https://x.test/${n}` });
    const ad = parseCustomAd({ type: "stack", header: "Further reading", items: [item(1), {}, item(2), item(3), item(4), item(5)] });
    expect(ad?.type === "stack" && ad.items.map((i) => i.headline)).toEqual(["H1", "H2", "H3", "H4"]);
    expect(customAdLinks(ad).map((link) => link.label)).toEqual(["H1", "H2", "H3", "H4"]);
  });

  it("knows when an ad is empty and which images it uses", () => {
    expect(hasContent({ type: "text", text: "", link: null })).toBe(false);
    expect(hasContent({ type: "stack", header: "x", items: [], ...DEFAULT_AD_STYLE })).toBe(false);
    expect(customAdImages({ type: "stack", header: "", items: [{ headline: "a", imageId: IMG, text: "", link: null }], ...DEFAULT_AD_STYLE })).toEqual([IMG]);
    expect(customAdSummary({ type: "space", headline: "Big news", imageId: null, text: "", link: null, button: null, layout: "top", ...DEFAULT_AD_STYLE })).toBe("Space ad · Big news");
  });

  it("parses the library: valid, unique entries only", () => {
    const ad = { type: "text", text: "Hi", link: null };
    expect(parseAdLibrary([{ id: "a", name: "A", ad }, { id: "a", name: "Dup", ad }, { id: "BAD ID", name: "B", ad }, { id: "c", name: "", ad }, { id: "d", name: "D", ad: { type: "x" } }]).map((item) => item.id)).toEqual(["a"]);
    expect(parseAdLibrary("nope")).toEqual([]);
    expect(newLibraryId("Navellier 15 days!", [{ id: "navellier-15-days" }])).toBe("navellier-15-days-2");
    expect(parseBottomPosition("before")).toBe("before");
    expect(parseBottomPosition("x")).toBe("after");
  });
});

describe("slot choices with the library", () => {
  const library: LibraryAd[] = [{ id: "nav", name: "Nav", ad: { type: "space", headline: "H", imageId: null, text: "", link: "https://x.test/nav", button: null, layout: "top", ...DEFAULT_AD_STYLE } }];

  it("accepts library and custom choices", () => {
    expect(acceptAdChoice("lib:nav", CODES, library)).toBe("lib:nav");
    expect(acceptAdChoice("lib:gone", CODES, library)).toBe("none");
    expect(acceptAdChoice("space", CODES)).toBe("space");
    expect(parseAdChoice("stack")).toEqual({ kind: "custom", type: "stack" });
    expect(adChoiceOptions(CODES, library).map((option) => option.value)).toEqual(["none", "text", "space", "stack", "lib:nav", "code:taboola"]);
  });

  it("resolves a library ad and its tracked links", () => {
    const resolved = resolveAd("lib:nav", {}, CODES, library);
    expect(resolved).toMatchObject({ kind: "custom", libraryId: "nav" });
    expect(resolvedAdLinks(resolved)).toEqual([{ url: "https://x.test/nav", label: "H" }]);
    expect(resolveAd("space", { custom: { type: "space", headline: "", text: "" } }, CODES)).toBeNull();
  });

  it("counts a library ad's clicks on the posts that show it", () => {
    const posts = [
      { id: "p1", topAd: "lib:nav", contentAd: "none", bottomAd: "none" },
      { id: "p2", topAd: "none", contentAd: "none", bottomAd: "lib:nav" },
      { id: "p3", topAd: "text", contentAd: "none", bottomAd: "none" },
    ];
    const stats = new Map([
      ["p1", { uniqueViews: 10, links: [{ url: "https://x.test/nav", kind: "ad", clicks: 3, unique: 2 }, { url: "https://other.test", kind: "content", clicks: 9, unique: 9 }] }],
      ["p2", { uniqueViews: 10, links: [{ url: "https://x.test/nav", kind: "ad", clicks: 1, unique: 1 }] }],
      ["p3", { uniqueViews: 50, links: [{ url: "https://x.test/nav", kind: "ad", clicks: 7, unique: 7 }] }],
    ]);
    expect(libraryAdStats(library[0]!, posts, stats)).toEqual({ posts: 2, uniqueViews: 20, clicks: 4, unique: 3, ctr: 0.15 });
  });
});
