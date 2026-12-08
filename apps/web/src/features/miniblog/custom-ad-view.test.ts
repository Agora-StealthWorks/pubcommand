import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DEFAULT_AD_STYLE, type CustomAd } from "../../../../../modules/miniblog/custom-ads";
import { CustomAdView } from "./article";

// The web vitest config compiles JSX with the classic runtime, which expects a global React.
(globalThis as { React?: typeof React }).React = React;

const links = { href: (url: string) => url, imageSrc: (id: string) => `/img/${id}` };
const space = (style: Partial<typeof DEFAULT_AD_STYLE>): CustomAd => ({ type: "space", headline: "Big news", imageId: null, text: "Read this", link: "https://x.test", button: null, layout: "top", ...DEFAULT_AD_STYLE, ...style });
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
});
