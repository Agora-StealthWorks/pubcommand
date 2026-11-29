/** Docuseries additions: the offer blocks, locked teasers, the header bar target and presets. */
import { describe, expect, it } from "vitest";
import { lines, normalizeBlock, normalizeBlocks, parseBonus, normalizeTarget } from "./blocks";
import { deadlineBar, deadlineButtonHref, normalizeDeadlineButtonUrl } from "./deadline";
import { linkItems, linkItemsFromForm } from "./links";
import { FUNNEL_PRESETS, presetBasics, presetColumns, presetDayResources, presetOfferBlocks } from "./presets";
import type { FunnelRules } from "./state";

describe("offer blocks", () => {
  it("cleans a pricing block: caps tiers, drops bad links, keeps lines", () => {
    const block = normalizeBlock({
      type: "pricing",
      heading: "Pick one",
      tiers: [
        { name: "Basic", price: "$97", features: "A\nB", bonuses: "Cookbook | $36\nCall", buttonText: "Buy", url: "https://shop.example/basic", highlight: false },
        { name: "Gold", price: "$197", url: "javascript:alert(1)", highlight: true },
        { name: "C" },
        { name: "D" },
      ],
    });
    expect(block?.type).toBe("pricing");
    if (block?.type !== "pricing") return;
    expect(block.tiers).toHaveLength(3);
    expect(block.tiers[0]!.url).toBe("https://shop.example/basic");
    expect(block.tiers[1]!.url).toBe("");
    expect(lines(block.tiers[0]!.features)).toEqual(["A", "B"]);
    expect(parseBonus("Cookbook | $36")).toEqual({ name: "Cookbook", value: "$36" });
    expect(parseBonus("Call")).toEqual({ name: "Call", value: "" });
  });

  it("testimonials clamp the rating; logos need https; faq and episodes keep their fields", () => {
    const [t, l, f, e] = normalizeBlocks([
      { type: "testimonials", items: [{ quote: "Great", name: "A", rating: 9 }, "junk"] },
      { type: "logos", items: [{ src: "http://insecure.example/a.png" }, { src: "https://cdn.example/b.png", alt: "B" }] },
      { type: "faq", items: [{ q: "Can I watch on my phone?", a: "Yes." }] },
      { type: "episodes", buttonText: "Unlock now", target: "#offer" },
    ]);
    expect(t?.type === "testimonials" && t.items).toEqual([{ quote: "Great", name: "A", role: "", rating: 5, photoAssetId: "", photoSrc: "" }]);
    expect(l?.type === "logos" && l.items.map((item) => item.src)).toEqual(["", "https://cdn.example/b.png"]);
    expect(f?.type === "faq" && f.items[0]!.q).toBe("Can I watch on my phone?");
    expect(e?.type === "episodes" && e.target).toBe("#offer");
  });

  it("#offer is a valid target everywhere", () => {
    expect(normalizeTarget("#offer")).toBe("#offer");
    expect(normalizeTarget("#elsewhere")).toBe("");
    expect(normalizeDeadlineButtonUrl("#offer")).toBe("#offer");
    expect(deadlineButtonHref("#offer", "/l/x")).toBe("#offer");
  });
});

describe("locked teasers", () => {
  it("keep #offer only for the locked style", () => {
    expect(linkItems([{ label: "Download transcript", url: "#offer", style: "locked" }])).toEqual([{ label: "Download transcript", url: "#offer", style: "locked", newTab: false }]);
    expect(linkItems([{ label: "x", url: "#offer", style: "button" }])).toEqual([]);
    const form: Record<string, string> = { r_label_0: "Audio", r_url_0: "#offer", r_style_0: "locked" };
    expect(linkItemsFromForm((key) => form[key] ?? null, "r")[0]?.style).toBe("locked");
  });
});

describe("header bar on the episode's expiry", () => {
  const rules: FunnelRules = { mode: "evergreen", timing: "per_viewer", startAt: null, endAt: null, closeAfterHours: null, closeMode: "page", progression: "scheduled", watchPercent: 80, livestreamUrl: null, waitlistEnabled: false };
  const now = new Date("2026-11-28T12:00:00Z");
  it("counts down to the episode expiry, and hides without one", () => {
    const bar = { enabled: true, target: "episode" as const, at: null, withinHours: 0 };
    const expires = new Date("2026-11-29T10:00:00Z");
    expect(deadlineBar(rules, bar, { watched: {}, keys: [] }, now, expires)?.at).toEqual(expires);
    expect(deadlineBar(rules, bar, { watched: {}, keys: [] }, now, null)).toBeNull();
  });
});

describe("presets", () => {
  it("every preset has a type and mode; docuseries sets the episode page up", () => {
    for (const preset of FUNNEL_PRESETS) expect(presetBasics(preset).siteType).toMatch(/launch|microsite/);
    expect(presetBasics("live").mode).toBe("live");
    expect(presetBasics("microsite").siteType).toBe("microsite");
    const docu = presetColumns("docuseries");
    expect(docu).toMatchObject({ accessHours: 24, navLayout: "sidebar", deadlineBarPosition: "header", deadlineBarTarget: "episode", countdownStyle: "flip" });
    expect(presetColumns("live")).toEqual({});
    expect(normalizeBlocks(presetOfferBlocks("docuseries")).map((block) => block.type)).toEqual(["headline", "countdown", "pricing", "testimonials", "faq", "episodes"]);
    expect(presetOfferBlocks("evergreen")).toEqual([]);
    expect(presetDayResources("docuseries").every((item) => item.style === "locked" && item.url === "#offer")).toBe(true);
  });
});

describe("design gaps closed (fonts, colours, layout, pricing, rating, uploads)", () => {
  it("loads a separate heading font and exposes second accent, highlight and layout sizes", async () => {
    const { normalizeDesign, fontHref, designCss } = await import("./design");
    const d = normalizeDesign({ page: { font: "inter", headingFont: "playfair", accent: "#111111", accent2: "#f2b43a", highlight: "#e11d2a", contentWidth: 1200, listWidth: 9999, videoRadius: 16, videoPadding: 0 } });
    expect(d.page.headingFont).toBe("playfair");
    expect(d.page.listWidth).toBe(640);
    expect(fontHref(d)).toBe("https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=Playfair+Display:wght@400;600;700;800&display=swap");
    const css = designCss(d);
    expect(css).toContain("--pcf-accent2:#f2b43a");
    expect(css).toContain("--pcf-highlight:#e11d2a");
    expect(css).toContain("--pcf-content-w:1200px");
    expect(css).toContain("--pcf-video-r:16px");
    expect(css).toContain(".pcf-frame{background:transparent;border:0}");
    expect(css).toContain('--pcf-heading-font:"Playfair Display", Georgia, serif');
    // Unset = the accent / body font, and junk is refused.
    const plain = normalizeDesign({ page: { headingFont: "comic", accent2: "red" } });
    expect(plain.page).toMatchObject({ headingFont: null, accent2: null, highlight: null, contentWidth: 960 });
  });

  it("pricing tiers: crossed-off lines, new tab, colour and image", async () => {
    const { normalizeBlock, offerLine } = await import("./blocks");
    expect(offerLine("~ Bonus cookbook | $49")).toEqual({ text: "Bonus cookbook | $49", off: true });
    expect(offerLine("All 9 episodes")).toEqual({ text: "All 9 episodes", off: false });
    const block = normalizeBlock({ type: "pricing", tiers: [{ name: "Gold", newTab: true, tone: "accent2", imageAssetId: "11111111-2222-3333-4444-555555555555", imageSrc: "javascript:alert(1)" }, { name: "Basic", tone: "rainbow" }] });
    if (block?.type !== "pricing") throw new Error("expected pricing");
    expect(block.tiers[0]).toMatchObject({ newTab: true, tone: "accent2", imageAssetId: "11111111-2222-3333-4444-555555555555", imageSrc: "" });
    expect(block.tiers[1]).toMatchObject({ newTab: false, tone: "accent" });
  });

  it("star rating block clamps the score", async () => {
    const { normalizeBlock, ratingScore } = await import("./blocks");
    expect(ratingScore("4,93")).toBe("4.9");
    expect(ratingScore("7", 5)).toBe("5");
    expect(ratingScore("abc")).toBe("");
    expect(normalizeBlock({ type: "rating", score: "4.9", count: "2,341 reviews" })).toMatchObject({ type: "rating", score: "4.9", outOf: 5, count: "2,341 reviews" });
  });

  it("episode grid shows descriptions by default; testimonials take a photo; buttons a colour", async () => {
    const { normalizeBlock } = await import("./blocks");
    expect(normalizeBlock({ type: "episodes" })).toMatchObject({ showSummary: true });
    expect(normalizeBlock({ type: "testimonials", items: [{ quote: "Great", photoSrc: "https://example.com/a.jpg" }] })).toMatchObject({ items: [{ photoSrc: "https://example.com/a.jpg", photoAssetId: "" }] });
    expect(normalizeBlock({ type: "button", tone: "highlight" })).toMatchObject({ tone: "highlight" });
    expect(normalizeBlock({ type: "headline", accentTone: "accent2" })).toMatchObject({ accentTone: "accent2" });
  });
});

describe("font choices", () => {
  it("offers Instrument Serif and Instrument Sans and loads both", async () => {
    const { FONT_KEYS, fontHref, normalizeDesign } = await import("./design");
    expect(FONT_KEYS).toEqual(expect.arrayContaining(["instrument_serif", "instrument_sans"]));
    const d = normalizeDesign({ page: { font: "instrument_sans", headingFont: "instrument_serif" } });
    expect(fontHref(d)).toBe("https://fonts.googleapis.com/css2?family=Instrument+Sans:wght@400;500;600;700&family=Instrument+Serif:ital@0;1&display=swap");
  });
});

describe("MAHA parity round 2", () => {
  it("partial design saves keep the rest of the design", async () => {
    const { mergeDesignInput, normalizeDesign } = await import("./design");
    const saved = { header: { bg: "#050a06", logoHeight: 80 }, page: { accent: "#ffb800", font: "inter" } };
    const merged = normalizeDesign(mergeDesignInput(saved, { page: { font: "instrument_sans" } }));
    expect(merged.header).toMatchObject({ bg: "#050a06", logoHeight: 80 });
    expect(merged.page).toMatchObject({ accent: "#ffb800", font: "instrument_sans" });
    expect(normalizeDesign(mergeDesignInput(saved, undefined)).page.accent).toBe("#ffb800");
  });

  it("block backgrounds: linear, radial glow and image with overlay", async () => {
    const { blockBackground, normalizeStyle } = await import("./blocks");
    const style = (patch: Record<string, unknown>) => normalizeStyle({ bg: "#284537", ...patch }, "text");
    expect(blockBackground(style({ bg: "#4a705d", bg2: "#284537", angle: 135 }))).toBe("linear-gradient(135deg, #4a705d, #284537)");
    expect(blockBackground(style({ bg2: "#2b614a", gradient: "radial", radialAt: "top" }))).toBe("radial-gradient(ellipse at center top, #2b614a 0%, #284537 70%)");
    expect(blockBackground(style({ imageDim: 40 }), "/l/x/asset/abc")).toBe('linear-gradient(rgba(40,69,55,0.40),rgba(40,69,55,0.40)), url("/l/x/asset/abc") center / cover no-repeat #284537');
    expect(blockBackground(style({}), 'javascript:alert(1)")')).toBe("#284537");
  });

  it("pricing cards, buttons, hosts, testimonials, episodes and bonus stack keep their new fields", async () => {
    const { normalizeBlock } = await import("./blocks");
    const pricing = normalizeBlock({ type: "pricing", cardWidth: 100, phoneAccordion: true, tiers: [{ name: "Gold", cardBg: "#2b614a", buttonColor: "#ffb800", buttonRadius: 12, offsetTop: 999, uppercase: true, passParams: true }] });
    if (pricing?.type !== "pricing") throw new Error("pricing");
    expect(pricing.cardWidth).toBe(240);
    expect(pricing.phoneAccordion).toBe(true);
    expect(pricing.tiers[0]).toMatchObject({ cardBg: "#2b614a", buttonColor: "#ffb800", buttonRadius: 12, offsetTop: 200, uppercase: true, passParams: true });
    expect(normalizeBlock({ type: "button", size: "xl", radius: 12, uppercase: true })).toMatchObject({ size: "xl", radius: 12, uppercase: true });
    expect(normalizeBlock({ type: "hosts", columns: 4, photoShape: "circle", cardBg: "#000000", initialCount: 8 })).toMatchObject({ columns: 4, photoShape: "circle", cardBg: "#000000", initialCount: 8 });
    expect(normalizeBlock({ type: "testimonials", columns: 9, expandable: true })).toMatchObject({ columns: 3, expandable: true });
    expect(normalizeBlock({ type: "episodes", playColor: "#03ad78", lockedButtonText: "Unlock Now" })).toMatchObject({ playColor: "#03ad78", lockedButtonText: "Unlock Now", columns: 3 });
    expect(normalizeBlock({ type: "bonuses", items: [{ title: "Cookbook", value: "$36", bullets: "a\nb" }] })).toMatchObject({ type: "bonuses", alternate: true, valueLabel: "Value:", items: [{ title: "Cookbook", value: "$36" }] });
  });

  it("design: button hover/size, header opacity and phone logo, list rows, countdown, sharing", async () => {
    const { designCss, normalizeDesign, designAssetIds } = await import("./design");
    const id = "11111111-2222-3333-4444-555555555555";
    const d = normalizeDesign({ header: { bg: "#050a06", bgOpacity: 30, sticky: true, logoMobileAssetId: id }, page: { buttonHover: "#cc9200", buttonSize: "xl", buttonUppercase: true }, nav: { rowBg: "#111d17", rowHoverBg: "#2b614a", rowBorder: "#44554d" }, countdown: { captions: false, labelFont: "heading" }, share: { imageAssetId: id, description: "  Watch   free " } });
    const css = designCss(d);
    expect(css).toContain("rgba(5,10,6,0.30)");
    expect(css).toContain(".pcf-header{position:sticky");
    expect(css).toContain("background:#cc9200");
    expect(css).toContain("padding:16px 64px");
    expect(css).toContain("text-transform:uppercase");
    expect(css).toContain("a.pcf-ep:hover{background:#2b614a}");
    expect(css).toContain(".pcf-flip-label,.pcf-cd-label{display:none}");
    expect(d.share.description).toBe("Watch free");
    expect(designAssetIds(d)).toEqual([id, id]);
  });

  it("text stays readable on its tile", async () => {
    const { readableOn } = await import("./checks");
    expect(readableOn("#ffffff", "#ffffff")).toBe("#0b1220");
    expect(readableOn("#52525b", "#ffffff")).toBe("#ffffff");
  });
});

describe("MAHA parity round 3", () => {
  it("joins blocks that share one background", async () => {
    const { blockGroups, normalizeBlock } = await import("./blocks");
    const make = (groupWithNext: boolean) => normalizeBlock({ type: "headline", heading: "x", style: { groupWithNext } })!;
    const [a, b, c, d] = [make(true), make(true), make(false), make(false)];
    expect(blockGroups([a, b, c, d]).map((group) => group.length)).toEqual([3, 1]);
    expect(blockGroups([make(true)]).map((group) => group.length)).toEqual([1]);
  });

  it("pricing per-card width, features heading, check marks and shadow; bonus side and cover width; long titles", async () => {
    const { normalizeBlock, MAX_TITLE } = await import("./blocks");
    const pricing = normalizeBlock({ type: "pricing", featureStyle: "checks", cardShadow: true, tiers: [{ name: "Basic", cardWidth: 384, featuresHeading: "HERE'S WHAT YOU'LL GET:" }] });
    expect(pricing).toMatchObject({ featureStyle: "checks", cardShadow: true, tiers: [{ cardWidth: 384, featuresHeading: "HERE'S WHAT YOU'LL GET:" }] });
    const long = "A".repeat(350);
    const bonuses = normalizeBlock({ type: "bonuses", heading: long, coverWidth: 999, items: [{ title: long, side: "right" }] });
    expect(bonuses).toMatchObject({ heading: long, coverWidth: 480, items: [{ title: long, side: "right" }] });
    expect(MAX_TITLE).toBeGreaterThanOrEqual(350);
    expect(normalizeBlock({ type: "episodes", lockedButtonStyle: "outline" })).toMatchObject({ lockedButtonStyle: "outline" });
  });

  it("title below the video and list status / blur options", async () => {
    const { normalizeDesign, designCss } = await import("./design");
    const d = normalizeDesign({ page: { titlePlacement: "below" }, nav: { statusSize: 15, statusBold: true, blur: 12 } });
    expect(d.page.titlePlacement).toBe("below");
    const css = designCss(d);
    expect(css).toContain(".pcf-ep-status,.pcf-ep-status.is-now,.pcf-tile-status,.pcf-tile-status.is-now{font-size:15px;font-weight:700}");
    expect(css).toContain("blur(12px)");
    expect(normalizeDesign({ page: { titlePlacement: "sideways" } }).page.titlePlacement).toBe("above");
  });
});

describe("MAHA parity round 4", () => {
  it("pricing price size, centred heads and check colour; bonus check colour", async () => {
    const { normalizeBlock } = await import("./blocks");
    expect(normalizeBlock({ type: "pricing", priceSize: 72, headAlign: "center", checkColor: "#8fd3a8" })).toMatchObject({ priceSize: 72, headAlign: "center", checkColor: "#8fd3a8" });
    expect(normalizeBlock({ type: "pricing", priceSize: 5, headAlign: "middle" })).toMatchObject({ priceSize: 20, headAlign: "left", checkColor: null });
  });

  it("pricing: per-package sizes, the was line and the phone head", () => {
    const block = normalizeBlock({ type: "pricing", nameSize: 48, wasStyle: "muted", wasStrike: false, wasAbove: true, imagePlace: "below-price", phoneHead: "full", tiers: [{ name: "Basic", price: "$97", priceSize: 60, nameSize: 36 }, { name: "Gold", price: "$197", priceSize: 3 }] });
    expect(block).toMatchObject({ nameSize: 48, wasStyle: "muted", wasStrike: false, wasAbove: true, imagePlace: "below-price", phoneHead: "full" });
    if (block?.type !== "pricing") throw new Error("pricing");
    expect(block.tiers[0]).toMatchObject({ priceSize: 60, nameSize: 36 });
    expect(block.tiers[1]).toMatchObject({ priceSize: 12, nameSize: 0 });
    // Saved blocks from before keep the red crossed-out price beside the amount.
    expect(normalizeBlock({ type: "pricing" })).toMatchObject({ wasStyle: "highlight", wasStrike: true, wasAbove: false, imagePlace: "top", phoneHead: "row", nameSize: 0 });
    expect(normalizeBlock({ type: "bonuses", checkColor: "#8fd3a8" })).toMatchObject({ checkColor: "#8fd3a8" });
  });

  it("status text: automatic, never bold, always bold", async () => {
    const { normalizeDesign, designCss } = await import("./design");
    expect(normalizeDesign({}).nav.statusBold).toBeNull();
    expect(designCss(normalizeDesign({ nav: { statusBold: false } }))).toContain("font-weight:400");
    expect(designCss(normalizeDesign({}))).not.toContain(".pcf-ep-status,.pcf-ep-status.is-now");
  });

  it("lists misspelt editor fields", async () => {
    const { unknownEditorFields } = await import("./editor-fields");
    expect(unknownEditorFields("design", { design: { page: { font: "inter", fnot: "x" }, hedaer: {} }, logoUrl: null, logoAsset: "x" })).toEqual(['"logoAsset"', 'design.page."fnot"', 'design."hedaer"']);
    expect(
      unknownEditorFields("offer", { blocks: [{ type: "pricing", priceSzie: 72, style: { bgg: "#000000" }, tiers: [{ name: "Gold", cardBG: "#111111" }] }, { type: "logos", items: [{ src: "https://x.test/a.png", width: 10 }] }, { type: "nope" }] }),
    ).toEqual(['blocks[0] (pricing)."priceSzie"', 'blocks[0] (pricing).style."bgg"', 'blocks[0] (pricing).tiers[0]."cardBG"', 'blocks[1] (logos).items[0]."width"', 'blocks[2] has an unknown type "nope"']);
    expect(unknownEditorFields("home", { blocks: [{ id: "b123456", type: "headline", heading: "Hi", style: { bg: null } }], shell: true, title: "x" })).toEqual([]);
  });
});
