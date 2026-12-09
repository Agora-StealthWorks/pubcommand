import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DEFAULT_AD_STYLE, type CustomAd } from "../../../../../modules/miniblog/custom-ads";
import { CustomAdView } from "./article";

// The web vitest config compiles JSX with the classic runtime, which expects a global React.
(globalThis as { React?: typeof React }).React = React;

const links = { href: (url: string) => url, imageSrc: (id: string) => `/img/${id}` };
const space = (style: Partial<typeof DEFAULT_AD_STYLE>): CustomAd => ({ type: "space", headline: "Big news", subhead: "", imageId: null, text: "Read this", link: "https://x.test", button: null, layout: "top", ...DEFAULT_AD_STYLE, ...style });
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
