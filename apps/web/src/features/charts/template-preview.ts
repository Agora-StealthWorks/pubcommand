import { renderChartSvg } from "../../../../../modules/charts/render";
import { normalizeSpec, type StyleSpec } from "../../../../../modules/charts/spec";

/** Example bars for template previews (no market data needed). */
export function demoBars() {
  const bars = [];
  let value = 40;
  for (let i = 0; i < 120; i += 1) {
    value *= 1 + 0.004 + 0.02 * Math.sin(i / 6) * 0.5;
    bars.push({ t: Date.UTC(2024, 0, 1) + i * 3 * 86_400_000, o: value, h: value, l: value, c: value });
  }
  return bars;
}

/** A template drawn at its design size with example data, as an SVG that fills its box's width. */
export function templatePreviewSvg(style: StyleSpec, index: number, bars = demoBars()): string {
  const spec = normalizeSpec({ ...style, size: { preset: "custom", w: style.design.w, h: style.design.h }, title: "Example ({ticker})", data: { symbol: "EXMPL" } }, "2026-01-01");
  return renderChartSvg({ spec, bars, meta: { ticker: "EXMPL", name: "Example", source: "example data", unit: "$" }, idPrefix: `t${index}`, imageHref: (id) => `/charts/assets/${id}` }).replace(
    /width="\d+" height="\d+"/,
    'width="100%"',
  );
}
