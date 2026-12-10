import { describe, expect, it } from "vitest";
import { acceptAdChoice, adChoiceOptions, parseAdChoice, resolveAd, resolvedAdLinks } from "./ads";
import { DEFAULT_AD_STYLE, adTextParagraphs, adTextToHtml, htmlText, customAdImages, customAdLinks, customAdSummary, hasContent, libraryAdStats, newLibraryId, parseAdLibrary, parseBottomPosition, parseCustomAd, type LibraryAd } from "./custom-ads";

const IMG = "11111111-2222-4333-8444-555555555555";
const CODES = [{ id: "taboola", name: "Taboola", network: "taboola" as const, code: "<div></div>" }];

describe("custom ads", () => {
  it("parses a space ad and drops unsafe links and image ids", () => {
    expect(parseCustomAd({ type: "space", headline: "  Just 15   days ", imageId: IMG, text: "Read\r\nthis", link: "javascript:alert(1)", button: " Watch " })).toEqual({
      type: "space",
      eyebrow: "",
      buttonWidth: "auto",
      buttonSize: "normal",
      headline: "Just 15 days",
      subhead: "",
      imageId: IMG,
      text: "Read\nthis",
      html: "",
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

  it("parses the subheadline, the left layout, button color and border thickness", () => {
    expect(parseCustomAd({ type: "space", headline: "x", subhead: "  (It's   So Easy) ", layout: "left", buttonColor: "#2F6F55", borderWidth: "5", border: "#2f6f55" })).toMatchObject({
      subhead: "(It's So Easy)",
      layout: "left",
      buttonColor: "#2f6f55",
      borderWidth: 4,
    });
    expect(parseCustomAd({ type: "space", headline: "x", layout: "diagonal", buttonColor: "green", borderWidth: "thick" })).toMatchObject({ layout: "top", buttonColor: null, borderWidth: null });
  });

  it("reads bold, italic and [link] markup in ad text, never HTML", () => {
    const runs = (text: string) => adTextParagraphs(text).map((p) => p.map((r) => [r.text, r.bold ? "b" : "", r.italic ? "i" : "", r.link ? "a" : ""].join("|")));
    expect(runs("Find **the one protein** *almost no woman* eats.\n\nNow, at 54")).toEqual([["Find |||", "the one protein|b||", " |||", "almost no woman||i|", " eats.|||"], ["Now, at 54|||"]]);
    expect(runs("Watch the [**eye-opening** video] now")).toEqual([["Watch the |||", "eye-opening|b||a", " video|||a", " now|||"]]);
    expect(runs("2 * 3 = 6 and [unclosed")).toEqual([["2 * 3 = 6 and [unclosed|||"]]);
    // Footnote and math stars stay as typed.
    expect(runs("Gained 312%* in 2024. *Results not typical.")).toEqual([["Gained 312%* in 2024. *Results not typical.|||"]]);
    expect(runs("5 * 3 * 2")).toEqual([["5 * 3 * 2|||"]]);
    // Bold and italic inside each other, and both at once.
    expect(runs("**bold *it* bold**")).toEqual([["bold |b||", "it|b|i|", " bold|b||"]]);
    expect(runs("*italic **bold** more*")).toEqual([["italic ||i|", "bold|b|i|", " more||i|"]]);
    expect(runs("***both***")).toEqual([["both|b|i|"]]);
    expect(runs("**[the one protein]** and *x\ny*")).toEqual([["the one protein|b||a", " and |||", "x\ny||i|"]]);
    // A Markdown-style url after [words] is dropped: every ad link goes to the ad's link.
    expect(runs("See [the video](https://evil.test/x) now")).toEqual([["See |||", "the video|||a", " now|||"]]);
    expect(runs("<b>hi</b>")).toEqual([["<b>hi</b>|||"]]);
    expect(adTextParagraphs("  \n\n ")).toEqual([]);
    expect(customAdLinks({ type: "space", eyebrow: "", buttonWidth: "auto", buttonSize: "normal", headline: "", subhead: "", imageId: null, text: "Find **[the one protein]** now", html: "", link: "https://x.test", button: null, layout: "top", ...DEFAULT_AD_STYLE })[0]?.label).toBe("Find the one protein now");
  });

  it("keeps the editor's HTML, turns old markup into editor HTML and tracks every link in it", () => {
    const ad = parseCustomAd({ type: "space", headline: "", text: "old", html: '<p>Hi <a href="https://other.test/v">video</a> and <a href="https://x.test">here</a></p>', link: "https://x.test" });
    expect(ad).toMatchObject({ text: "", html: '<p>Hi <a href="https://other.test/v">video</a> and <a href="https://x.test">here</a></p>' });
    expect(customAdLinks(ad).map((link) => [link.url, link.label])).toEqual([
      ["https://x.test", "Hi video and here"],
      ["https://other.test/v", "video"],
    ]);
    expect(hasContent(parseCustomAd({ type: "space", html: "<p> </p>" }))).toBe(false);
    expect(parseCustomAd({ type: "space", text: "keep", html: "<p></p>" })).toMatchObject({ text: "keep", html: "" });
    expect(adTextToHtml("Find **[the one]** <now>\nok\n\n*Two*", 'https://x.test/?a=1&b="2"')).toBe('<p>Find <a href="https://x.test/?a=1&amp;b=&quot;2&quot;"><strong>the one</strong></a> &lt;now&gt;<br>ok</p><p><em>Two</em></p>');
    expect(adTextToHtml("a [b]", null)).toBe("<p>a b</p>");
    expect(htmlText("<p>A &amp; B</p><p>C</p>")).toBe("A & B C");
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
    expect(customAdSummary({ type: "space", eyebrow: "", buttonWidth: "auto", buttonSize: "normal", headline: "Big news", subhead: "", imageId: null, text: "", html: "", link: null, button: null, layout: "top", ...DEFAULT_AD_STYLE })).toBe("Space ad · Big news");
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
  const library: LibraryAd[] = [{ id: "nav", name: "Nav", ad: { type: "space", eyebrow: "", buttonWidth: "auto", buttonSize: "normal", headline: "H", subhead: "", imageId: null, text: "", html: "", link: "https://x.test/nav", button: null, layout: "top", ...DEFAULT_AD_STYLE } }];

  it("accepts library and custom choices", () => {
    expect(acceptAdChoice("lib:nav", CODES, library)).toBe("lib:nav");
    expect(acceptAdChoice("lib:gone", CODES, library)).toBe("none");
    expect(acceptAdChoice("space", CODES)).toBe("space");
    expect(parseAdChoice("stack")).toEqual({ kind: "custom", type: "stack" });
    expect(adChoiceOptions(CODES, library).map((option) => option.value)).toEqual(["none", "text", "space", "ribbon", "stack", "lib:nav", "code:taboola"]);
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

describe("ribbon space ad and text ad sponsor line", () => {
  const IMG = "11111111-2222-4333-8444-555555555555";
  const ICON = "66666666-7777-4888-8999-aaaaaaaaaaaa";

  it("parses a ribbon ad with its source line and both images", () => {
    const ad = parseCustomAd({ type: "ribbon", headline: " Luna sounds alarm ", text: "Rep. Luna intends to strip it.", source: "Washington Examiner", sourceIconId: ICON, imageId: IMG, link: "https://x.test/a", align: "center" });
    expect(ad).toMatchObject({ type: "ribbon", headline: "Luna sounds alarm", source: "Washington Examiner", sourceIconId: ICON, imageId: IMG, link: "https://x.test/a" });
    expect(hasContent(ad)).toBe(true);
    expect(customAdImages(ad)).toEqual([IMG, ICON]);
    expect(customAdLinks(ad)).toEqual([{ url: "https://x.test/a", label: "Luna sounds alarm" }]);
    expect(customAdSummary(ad!)).toBe("Ribbon space ad · Luna sounds alarm");
    expect(hasContent(parseCustomAd({ type: "ribbon", source: "Only a source" }))).toBe(false);
    expect(parseCustomAd({ type: "ribbon", headline: "H", imageId: "not-an-id", link: "javascript:alert(1)" })).toMatchObject({ imageId: null, link: null });
  });

  it("offers the ribbon as a custom ad choice", () => {
    expect(parseAdChoice("ribbon")).toEqual({ kind: "custom", type: "ribbon" });
    expect(adChoiceOptions(CODES).map((option) => option.label)).toContain("Custom ribbon space ad");
  });

  it("keeps a text ad's sponsor line and look; older text ads get the grey box", () => {
    expect(parseCustomAd({ type: "text", text: "Why chairs get harder", link: "https://x.test", sponsor: "Daily Health Digital", look: "plain" })).toEqual({ type: "text", text: "Why chairs get harder", link: "https://x.test", sponsor: "Daily Health Digital", look: "plain" });
    expect(parseCustomAd({ type: "text", text: "Old ad" })).toMatchObject({ sponsor: "", look: "box" });
    expect(parseCustomAd({ type: "text", text: "x", look: "fancy" })).toMatchObject({ look: "box" });
  });

  it("resolves a text ad from the post's columns plus the sponsor line from the slot's JSON", () => {
    const resolved = resolveAd("text", { text: "Why chairs get harder", link: "https://x.test", custom: { type: "text", sponsor: "Daily Health Digital", look: "plain" } }, CODES);
    expect(resolved).toEqual({ kind: "custom", libraryId: null, ad: { type: "text", text: "Why chairs get harder", link: "https://x.test", sponsor: "Daily Health Digital", look: "plain" } });
    expect(resolveAd("text", { text: "Old", link: null }, CODES)).toEqual({ kind: "custom", libraryId: null, ad: { type: "text", text: "Old", link: null } });
  });
});
