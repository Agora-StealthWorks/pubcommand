import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DEFAULT_AD_STYLE, type CustomAd } from "../../../../../modules/miniblog/custom-ads";
import { CustomAdView } from "./article";
import { cleanCustomAd } from "./ad-html";

// The web vitest config compiles JSX with the classic runtime, which expects a global React.
(globalThis as { React?: typeof React }).React = React;

const links = { href: (url: string) => url, imageSrc: (id: string) => `/img/${id}` };
const space = (style: Partial<typeof DEFAULT_AD_STYLE>): CustomAd => ({ type: "space", eyebrow: "", buttonWidth: "auto", buttonSize: "normal", headline: "Big news", subhead: "", imageId: null, text: "Read this", html: "", link: "https://x.test", button: null, layout: "top", ...DEFAULT_AD_STYLE, ...style });
const html = (ad: CustomAd) => renderToStaticMarkup(createElement(CustomAdView, { ad, links }));

describe("CustomAdView style", () => {
  it("adds no style for the default look", () => {
    expect(html(space({}))).not.toContain("style=\"--");
    expect(html(space({}))).toContain("Details here");
  });

  it("sets alignment, sizes and link color as variables on the ad only", () => {
    const out = html(space({ align: "center", headlineSize: 28, textSize: 17, linkColor: "#0a7c2f" }));
    expect(out).toContain("--mb-ad-align:center");
    expect(out).toContain("--mb-ad-h:28px");
    expect(out).toContain("--mb-ad-t:17px");
    expect(out).toContain("--mb-accent:#0a7c2f");
    expect(html(space({ align: "left" }))).not.toContain("--mb-ad-align");
  });

  it("draws the box only with a background or border", () => {
    expect(html(space({ bg: "#f5f7fa" }))).toContain("background:#f5f7fa");
    expect(html(space({ border: "#d0d5dd" }))).toContain("border:2px solid #d0d5dd");
  });

  it("uses the chosen border thickness and button color", () => {
    expect(html(space({ border: "#2f6f55", borderWidth: 3 }))).toContain("border:3px solid #2f6f55");
    const out = html({ ...space({ buttonColor: "#2f6f55", align: "center" }), button: "See the video" } as CustomAd);
    expect(out).toContain("--mb-ad-button:#2f6f55");
    expect(out).toContain("--mb-ad-button-ink:#ffffff");
    expect(out).toContain('class="mb-space-cta"');
    expect(out).not.toContain("Details here");
  });
});

describe("CustomAdView content", () => {
  it("shows the subheadline, wraps text around a left image and formats the text", () => {
    const ad = { ...space({}), subhead: "(It's So Easy)", layout: "left", imageId: "11111111-2222-4333-8444-555555555555", text: "Find **the one protein**.\n\nWatch the [eye-opening video]." } as CustomAd;
    const out = html(ad);
    expect(out).toContain('<p class="mb-space-sub">(It&#x27;s So Easy)</p>');
    expect(out).toContain("mb-space-wrap");
    expect(out).toContain("<strong>the one protein</strong>");
    expect(out).toContain('<a href="https://x.test" rel="nofollow sponsored noopener">eye-opening video</a>');
    expect(out.match(/class="mb-space-t"/g)?.length).toBe(2);
  });
});

describe("CustomAdView rich text", () => {
  it("cleans the editor HTML, points links at the tracked address and marks them sponsored", () => {
    const ad = cleanCustomAd({ ...space({}), text: "", html: '<p>See <a href="https://x.test" rel="noopener" onclick="x()">this</a></p><script>alert(1)</script><img src=x onerror=alert(1)>' } as CustomAd);
    const out = renderToStaticMarkup(createElement(CustomAdView, { ad, links: { href: (url: string) => (url === "https://x.test" ? "/b/s/go/1" : null), imageSrc: () => "" } }));
    expect(out).not.toMatch(/script|onclick|onerror|<img/);
    expect(out).toContain('<a rel="nofollow sponsored noopener" href="/b/s/go/1">this</a>');
    expect(out).not.toContain("Read this");
  });
});

describe("CustomAdView label", () => {
  it("shows the small label above the headline", () => {
    const out = html({ ...space({}), eyebrow: "Sponsored" } as CustomAd);
    expect(out).toMatch(/<p class="mb-space-eyebrow">Sponsored<\/p><a class="mb-space-h"/);
    expect(html(space({}))).not.toContain("mb-space-eyebrow");
  });
});

describe("CustomAdView button width", () => {
  it("makes the button wide or full width when asked", () => {
    const withButton = (buttonWidth: string) => html({ ...space({}), button: "Watch", buttonWidth } as CustomAd);
    expect(withButton("auto")).toContain('<div class="mb-space-cta">');
    expect(withButton("wide")).toContain('class="mb-space-cta mb-space-cta-wide"');
    expect(withButton("full")).toContain('class="mb-space-cta mb-space-cta-full"');
    expect(html({ ...space({}), button: "Watch", buttonWidth: "wide", buttonSize: "large" } as CustomAd)).toContain('class="mb-space-cta mb-space-cta-wide mb-space-cta-large"');
  });
});

describe("CustomAdView ribbon and plain text ads", () => {
  const ribbon = (extra: Partial<Extract<CustomAd, { type: "ribbon" }>> = {}): CustomAd => ({ type: "ribbon", headline: "Luna sounds alarm", text: "She intends to strip it.", source: "Washington Examiner", sourceIconId: "icon-1", imageId: "img-1", link: "https://x.test/r", ...DEFAULT_AD_STYLE, ...extra });

  it("draws the ribbon as one sponsored link with the source line and the image", () => {
    const out = html(ribbon());
    expect(out).toMatch(/^<a class="mb-ribbon" data-ad="ribbon" href="https:\/\/x.test\/r" rel="nofollow sponsored noopener"/);
    expect(out).toContain('<span class="mb-ribbon-h">Luna sounds alarm</span>');
    expect(out).toContain('<span class="mb-ribbon-src"><img class="mb-ribbon-icon" src="/img/icon-1"');
    expect(out).toContain("Washington Examiner</span>");
    expect(out).toContain('<img class="mb-ribbon-img" src="/img/img-1"');
  });

  it("is a plain card without a link, and takes its colors", () => {
    const out = html(ribbon({ link: null, bg: "#fafafa", border: "#cccccc", linkColor: "#0a7c2f" }));
    expect(out).toMatch(/^<div class="mb-ribbon"/);
    expect(out).toContain("background:#fafafa");
    expect(out).toContain("border:2px solid #cccccc");
    expect(out).toContain("--mb-ribbon-h:#0a7c2f");
  });

  it("draws the plain text ad as a bold link and the sponsor line", () => {
    const out = html({ type: "text", text: "Why Getting Out of A Chair Gets Harder", link: "https://x.test/t", sponsor: "Daily Health Digital", look: "plain" });
    expect(out).toBe('<p class="mb-textad-plain" data-ad="text"><a class="mb-textad-link" href="https://x.test/t" rel="nofollow sponsored noopener">Why Getting Out of A Chair Gets Harder</a> <span class="mb-textad-sponsor">[Sponsored by Daily Health Digital]</span></p>');
    expect(html({ type: "text", text: "Boxed", link: null, sponsor: "Acme" })).toBe('<div class="mb-textad">Boxed <span class="mb-textad-sponsor">[Sponsored by Acme]</span></div>');
  });
});
