import { describe, expect, it } from "vitest";
import { autoInterval } from "./bot";
import { familyOf, fontFileFor, snapWeight } from "./font-catalog";
import { applyPerfColors, arrowGeometry, barIndex, dateTicks, measureText, niceTicks, renderChart, withoutSource } from "./render";
import { SIZE_PRESETS, normalizeSpec, normalizeTheme, type ArrowOverlay, type SizePreset } from "./spec";
import { fromOxfordHub } from "./oxfordhub";
import { STARTER_TEMPLATES, defaultSpec, startersFor } from "./templates";
import { displayText, literalFigures, tokenValues, type ChartBar } from "./tokens";

const DAY = 86_400_000;
const bars: ChartBar[] = Array.from({ length: 300 }, (_v, i) => {
  const c = 40 + i * 0.4 + Math.sin(i / 5) * 3;
  return { t: Date.UTC(2023, 0, 2) + i * DAY, o: c - 0.5, h: c + 1, l: c - 1, c };
});
const meta = { ticker: "TEST", name: "Test Co", source: "Fixture", unit: "$" };

/** A chart with every option the old OxfordHub ChartBuilder had switched on. */
function everything() {
  return normalizeSpec(
    {
      ...defaultSpec("2024-01-01"),
      chartType: "area",
      lineLabels: true,
      theme: {
        background: "#000000",
        background2: "#1e1b4b",
        bgKind: "radial",
        pattern: "dots",
        patternColor: "rgba(255,255,255,0.1)",
        header: { fill: "#1d4ed8", align: "center" },
        border: "#ffffff",
        title: { size: 72, weight: 800, color: "#ffffff", uppercase: true, font: "Montserrat", italic: true, glow: "#22d3ee" },
        subtitle: { size: 40, weight: 500, color: "#ffffff", uppercase: false, font: "Oswald" },
        axis: { size: 30, weight: 400, color: "#ffffff", uppercase: false, font: "Barlow Condensed" },
        footer: { size: 24, weight: 400, color: "#ffffff", uppercase: false, font: "Open Sans" },
        line: { color: "#22d3ee", width: 8, smooth: true, glow: true, dashed: true, gradient: [{ offset: 0, color: "#22d3ee" }, { offset: 0.5, color: "#3b82f6" }, { offset: 1, color: "#a855f7" }] },
        area: { color: "#22d3ee", opacity: 0.5, color2: "#a855f7", opacity2: 0.1 },
        grid: { color: "rgba(255,255,255,0.2)", width: 2, dashed: true, show: true, vertical: true, frame: true },
        axisSide: "left",
        yAxis: { prefix: "$", suffix: "k", min: 30, max: 200, ticks: 8, decimals: 1, title: "Share price", line: true },
        xAxis: { dates: "auto", format: "long", density: 1.5, title: "Date", style: { size: 26, weight: 700, color: "#facc15", uppercase: true, font: "Roboto Condensed" } },
        paddingSides: { top: 0.06, right: 0.04, bottom: 0.05, left: 0.03 },
        plot: { fill: "rgba(255,255,255,0.05)", radius: 30, border: "#ffffff", borderWidth: 3 },
        titleAccent: "#facc15",
      },
      overlays: [
        {
          id: "h",
          type: "headline",
          text: "UP **{gain}**\n→ {grow:1000}",
          x: 0.1,
          y: 0.3,
          style: { size: 90, weight: 900, color: "#000000", uppercase: true, font: "Archivo Black" },
          align: "center",
          lineHeight: 1.2,
          box: { fill: "#facc15", radius: 20, padX: 30, padY: 20, shadow: true },
          sub: { text: "IN {days} DAYS", style: { size: 40, weight: 700, color: "#ffffff", uppercase: true, font: "Permanent Marker" }, fill: "#000000", position: "below" },
          perfColor: true,
        },
        { id: "c", type: "callout", text: "Bought", x: 0.2, y: 0.6, style: { size: 36, weight: 700, color: "#22d3ee", uppercase: false }, variant: "text", pointer: "arrow", pointAt: "end-30", lineColor: "#22d3ee", perfColor: true },
        { id: "a", type: "arrow", x1: 0.3, y1: 0.8, x2: 0.7, y2: 0.3, bend: 0.5, color: "#ffffff", width: 14, shape: "curve", head: "open", headSize: 4, taper: true, perfColor: true },
        { id: "s", type: "arrow", x1: 0.5, y1: 0.5, x2: 0.6, y2: 0.6, bend: 0.5, color: "#ffffff", width: 6, shape: "straight", head: "none" },
        { id: "d", type: "dot", at: "high", color: "#22d3ee", radius: 14, label: "{end}", hollow: true, fill: "#000000", ring: "rgba(34,211,238,0.3)", perfColor: true },
        { id: "b", type: "band", from: "end-40", to: "end", fill: "#16a34a", opacity: 0.3, border: "#4ade80" },
      ],
    },
    "2024-01-01",
  );
}

describe("every OxfordHub customization option", () => {
  it("normalizes and keeps every option", () => {
    const spec = everything();
    const t = spec.theme;
    expect(t.bgKind).toBe("radial");
    expect(t.title).toMatchObject({ font: "Montserrat", italic: true, glow: "#22d3ee" });
    expect(t.line).toMatchObject({ smooth: true, glow: true, dashed: true });
    expect(t.line.gradient).toHaveLength(3);
    expect(t.yAxis).toMatchObject({ prefix: "$", suffix: "k", min: 30, max: 200, ticks: 8, decimals: 1, line: true });
    expect(t.xAxis.style?.font).toBe("Roboto Condensed");
    expect(spec.overlays.map((o) => o.type)).toEqual(["headline", "callout", "arrow", "arrow", "dot", "band"]);
    const head = spec.overlays[0];
    expect(head?.type === "headline" && head.sub?.fill).toBe("#000000");
    expect(spec.overlays[1]).toMatchObject({ pointAt: "end-30", variant: "text", pointer: "arrow" });
  });

  it("renders every option at every size without broken numbers", () => {
    const base = everything();
    for (const preset of Object.keys(SIZE_PRESETS) as SizePreset[]) {
      const spec = { ...base, size: { preset, ...SIZE_PRESETS[preset] } };
      const { svg } = renderChart({ spec, bars, meta });
      expect(svg).not.toMatch(/NaN|Infinity|undefined/);
    }
    const { svg } = renderChart({ spec: base, bars, meta });
    expect(svg).toContain("<radialGradient");
    expect(svg).toContain("<pattern");
    expect(svg).toContain('data-band="header"');
    expect(svg).toContain('font-family="Montserrat, Inter');
    expect(svg).toContain('font-style="italic"');
    expect(svg).toMatch(/filter="url\(#c-glow0\)"/);
    expect(svg).toContain('data-glow="1"');
    expect(svg).toContain("stroke-dasharray");
    expect(svg).toContain('stroke="url(#c-line)"');
    expect(svg).toContain('data-grid="v"');
    expect(svg).toContain('data-grid="frame"');
    expect(svg).toContain('data-axis-line="y"');
    expect(svg).toContain('data-axis-title="y"');
    expect(svg).toContain(">DATE<");
    expect(svg).toContain('clip-path="url(#c-clip)"');
    expect(svg).toContain('data-overlay-type="band"');
    expect(svg).toContain("feDropShadow");
    expect(svg).toContain(">$50.0k<");
    // The arrow symbol in a family without it falls back to Inter in its own run.
    expect(svg).toMatch(/font-family="Inter, Arial[^"]*" font-size="[^"]+" font-weight="\d+"[^>]*>→/);
  });

  it("plots growth of $N and labels the axis in dollars", () => {
    const spec = normalizeSpec({ ...defaultSpec("2024-01-01"), theme: { yAxis: { growth: 10_000 } } }, "2024-01-01");
    const result = renderChart({ spec, bars, meta });
    expect(result.layout.yMin).toBeLessThanOrEqual(10_000);
    expect(result.layout.yMax).toBeGreaterThan(20_000);
    // Tokens still come from the real closes.
    expect(result.tokens.start).toBe("$40.00");
  });

  it("leaves out the data source when hideSource is on, and keeps a typed footer", () => {
    const base = defaultSpec("2024-01-01");
    expect(renderChart({ spec: base, bars, meta }).svg).toContain("Source: ");
    const hidden = normalizeSpec({ ...base, hideSource: true }, "2024-01-01");
    expect(hidden.hideSource).toBe(true);
    expect(renderChart({ spec: hidden, bars, meta }).svg).not.toContain("Source: ");
    expect(renderChart({ spec: hidden, bars, meta }).svg).toContain("Past performance does not guarantee future results.");
    const typed = normalizeSpec({ ...base, hideSource: true, footerLeft: "Chart by MTA" }, "2024-01-01");
    expect(renderChart({ spec: typed, bars, meta }).svg).toContain("Chart by MTA");
    expect(withoutSource("Source: {source}")).toBe("");
  });

  it("hides dates, or shows only the first and last", () => {
    const hidden = normalizeSpec({ ...defaultSpec("2024-01-01"), theme: { xAxis: { dates: "none" } } }, "2024-01-01");
    expect(renderChart({ spec: hidden, bars, meta }).svg).not.toContain(">Jan '24<");
    const ends = normalizeSpec({ ...defaultSpec("2024-01-01"), theme: { xAxis: { dates: "endpoints" } } }, "2024-01-01");
    const svg = renderChart({ spec: ends, bars, meta }).svg;
    expect(svg).toContain(">Jan 2, 2023<");
  });

  it("formats date labels short, long or as day numbers", () => {
    const year = bars.slice(0, 300);
    expect(dateTicks(year, 12, "long").some((tick) => /^[A-Z][a-z]+ \d{4}$/.test(tick.label))).toBe(true);
    const acrossNewYear = year.map((bar) => ({ ...bar, t: bar.t + 180 * DAY }));
    expect(dateTicks(acrossNewYear, 12, "short").some((tick) => /^'\d\d$/.test(tick.label))).toBe(true);
    expect(dateTicks(year.slice(0, 20), 30, "day").every((tick) => /^\d{1,2}$/.test(tick.label))).toBe(true);
  });

  it("runs a typed range exactly min → max", () => {
    expect(niceTicks(30, 200, 8, true)).toMatchObject({ lo: 30, hi: 200 });
    expect(niceTicks(30, 200, 8, true).ticks[0]).toBeGreaterThanOrEqual(30);
  });

  it("finds bars counted from either end", () => {
    expect(barIndex(bars, "end-10")).toBe(289);
    expect(barIndex(bars, "start+5")).toBe(5);
    expect(barIndex(bars, "end-9999")).toBe(0);
  });

  it("colors by performance and turns a losing arrow downward", () => {
    const spec = everything();
    const down = applyPerfColors(spec, -20);
    const arrow = down.overlays.find((o) => o.id === "a") as ArrowOverlay;
    expect(arrow.color).toBe(spec.theme.candle.down);
    expect(arrow.y2).toBeGreaterThan(arrow.y1);
    const up = applyPerfColors(spec, 20);
    expect(up.overlays.find((o) => o.id === "d")).toMatchObject({ color: spec.theme.candle.up });
  });
});

describe("older charts keep their look", () => {
  it("reads a second background color as a top-to-bottom fade", () => {
    expect(normalizeTheme({ background: "#000000", background2: "#111111" }).bgKind).toBe("linear");
    expect(normalizeTheme({ background: "#000000" }).bgKind).toBe("solid");
  });

  it("fills in the new options with defaults that change nothing", () => {
    const spec = normalizeSpec({ overlays: [{ type: "arrow" }, { type: "dot" }, { type: "headline", box: { fill: "#fff" } }] }, "2024-01-01");
    expect(spec.overlays[0]).toMatchObject({ shape: "curve", curve: "arc", head: "filled", headSize: 3.2, taper: false, perfColor: false });
    expect(spec.overlays[1]).toMatchObject({ hollow: false, fill: null, ring: null });
    expect(spec.overlays[2]).toMatchObject({ lineHeight: 1.08, sub: null, box: { shadow: false } });
    expect(spec.theme.yAxis).toMatchObject({ prefix: null, min: null, max: null, ticks: 5, decimals: -1, growth: null });
    expect(spec.lineLabels).toBe(false);
  });

  it("draws a hockey-stick arrow the way the OxfordHub Chart Builder did", () => {
    const base = { x1: 0.1, y1: 0.9, x2: 0.9, y2: 0.1, bend: 0.6, width: 10, head: "filled" as const, headSize: 4 };
    const g = arrowGeometry({ ...base, curve: "hockey" }, 1, 2000, 1000);
    // The control point moves 60% of the way from the middle toward the corner under the tip (x2, y1).
    expect(g.cx).toBeCloseTo(1000 + (1800 - 1000) * 0.6);
    expect(g.cy).toBeCloseTo(500 + (900 - 500) * 0.6);
    // Head length is width × headSize, never capped; a filled head covers 70% of it.
    expect(g.head).toBe(40);
    expect(Math.hypot(g.x2 - g.base.x, g.y2 - g.base.y)).toBeCloseTo(28);
    // A negative bend swings toward the other corner (x1, y2).
    const flipped = arrowGeometry({ ...base, bend: -1, curve: "hockey" }, 1, 2000, 1000);
    expect([flipped.cx, flipped.cy]).toEqual([200, 100]);
    // Arc arrows (the default) keep PubCommand's sideways bow.
    const arc = arrowGeometry(base, 1, 2000, 1000);
    expect(arc.cx).toBeCloseTo(1000 + (800 / Math.hypot(1600, 800)) * 0.6 * Math.hypot(1600, 800) * 0.35);
  });

  it("accepts the old app's arrow `style` field", () => {
    const spec = normalizeSpec({ overlays: [{ type: "arrow", style: "straight" }] }, "2024-01-01");
    expect(spec.overlays[0]).toMatchObject({ shape: "straight" });
  });
});

describe("fonts", () => {
  it("snaps weights to what each family ships", () => {
    expect(snapWeight("Archivo Black", 800)).toBe(400);
    expect(snapWeight("Montserrat", 600)).toBe(700);
    expect(fontFileFor("Inter", 800, true)).toBe("Inter_800ExtraBold_Italic.ttf");
    expect(fontFileFor("Oswald", 700, true)).toBe("Oswald_700Bold.ttf");
    expect(familyOf("Open Sans, Inter, Arial")).toBe("Open Sans");
    expect(familyOf("Comic Sans")).toBe("Inter");
  });

  it("measures condensed fonts narrower than Inter", () => {
    expect(measureText("GAIN", 700, 100, "Barlow Condensed")).toBeLessThan(measureText("GAIN", 700, 100));
  });
});

describe("growth tokens", () => {
  it("shows what an amount grew to and keeps it from counting as a typed figure", () => {
    const tokens = tokenValues({ first: 10, last: 25, high: 25, low: 10, gainPct: 150, cagrPct: null, years: 0.5, firstDate: "2024-01-01", lastDate: "2024-07-01" }, { ticker: "X", name: "X", source: "", unit: "$" });
    expect(displayText("$1,000 into {grow:1000}", tokens, 150)).toBe("$1,000 into $2,500");
    expect(displayText("{amount:10000} → {grow:10000}", tokens, 150)).toBe("$10,000 → $25,000");
    expect(tokens.days).toBe("183");
    expect(literalFigures("{grow:1000}")).toEqual([]);
  });
});

describe("QA follow-ups", () => {
  it("keeps the dark starter templates' gradient backgrounds", () => {
    for (const slug of ["promo-midnight", "promo-green"]) {
      const style = STARTER_TEMPLATES.find((tpl) => tpl.slug === slug)!.style;
      const spec = normalizeSpec({ ...defaultSpec("2024-01-01", style) }, "2024-01-01");
      expect(["linear", "radial"]).toContain(spec.theme.bgKind);
      expect(renderChart({ spec, bars, meta }).svg).toContain('fill="url(#c-bg)"');
    }
  });

  it("uses intraday bars for 1D and 5D requests", () => {
    expect(autoInterval("1D", null, null)).toBe("5min");
    expect(autoInterval("5D", null, null)).toBe("hour");
  });

  it("slants italic text in a face without an italic file, and uses the file where there is one", () => {
    const spec = normalizeSpec({ ...defaultSpec("2024-01-01"), title: "Slanted", theme: { title: { size: 60, weight: 700, color: "#000000", uppercase: false, font: "Oswald", italic: true } } }, "2024-01-01");
    const svg = renderChart({ spec, bars, meta }).svg;
    expect(svg).toMatch(/transform="translate\([^)]+\) skewX\(-12\)"[^>]*font-family="Oswald/);
    const real = normalizeSpec({ ...defaultSpec("2024-01-01"), title: "Real", theme: { title: { size: 60, weight: 800, color: "#000000", uppercase: false, font: "Montserrat", italic: true } } }, "2024-01-01");
    expect(renderChart({ spec: real, bars, meta }).svg).toMatch(/font-family="Montserrat[^"]*" font-size="[^"]+" font-weight="800" font-style="italic"/);
  });

  it("does not offer the growth factor as a token", () => {
    const tokens = tokenValues({ first: 10, last: 25, high: 25, low: 10, gainPct: 150, cagrPct: null, years: 1, firstDate: "2024-01-01", lastDate: "2025-01-01" }, { ticker: "X", name: "X", source: "", unit: "$" });
    expect(displayText("{growthFactor}", tokens, 150)).toBe("{growthFactor}");
  });
});

describe("OxfordHub template import", () => {
  const slugs = (org: { name: string; slug: string; brands: string[] }) => startersFor(org).map((t) => t.slug);

  it("gives every organization the OxfordHub promo templates, and the org-only ones only to their org", () => {
    const other = slugs({ name: "Northstar Publishing", slug: "northstar", brands: ["Northstar Desk"] });
    expect(other).toContain("oxfordhub-midnight-navy");
    expect(other.filter((s) => s.startsWith("oxfordhub-")).length).toBe(19);
    expect(other).not.toContain("oxfordhub-oxford-club-clean");
    expect(other).not.toContain("oxfordhub-mta-light");
    const oxford = slugs({ name: "The Oxford Group", slug: "oxford", brands: ["The Oxford Club"] });
    expect(oxford).toContain("oxfordhub-oxford-club-clean");
    expect(oxford).not.toContain("oxfordhub-mta-light");
    const withMta = slugs({ name: "The Oxford Group", slug: "oxford", brands: ["Monument Traders Alliance"] });
    expect(withMta).toEqual(expect.arrayContaining(["oxfordhub-oxford-club-clean", "oxfordhub-mta-light"]));
    const mta = slugs({ name: "Monument Traders Alliance", slug: "mta", brands: [] });
    expect(mta).toEqual(expect.arrayContaining(["oxfordhub-mta-light", "oxfordhub-xai", "oxfordhub-mta-dark", "oxfordhub-matts-private-wire", "oxfordhub-early-opportunities-light", "oxfordhub-mta-candles-light-copy"]));
    expect(mta).not.toContain("oxfordhub-oxford-club-clean");
    expect(other).not.toContain("oxfordhub-mta-dark");
  });

  it("converts the old styles: fonts, gradients, two-tier boxes, bands and a tight fit", () => {
    const style = fromOxfordHub({
      chartType: "line",
      size: { preset: "promo", w: 2000, h: 1000 },
      theme: {
        background: { kind: "radial", color: "#000000", color2: "#111827" },
        line: { color: "#22d3ee", width: 8, glow: true, gradient: [{ offset: 0, color: "#22d3ee" }, { offset: 1, color: "#a855f7" }] },
        area: { enabled: true, top: "#22d3ee", topOpacity: 0.5, bottom: "#000000", bottomOpacity: 0 },
        axis: { prefix: "$", tickCount: 6, dates: "endpoints" },
        title: { font: "Barlow Condensed", weight: 700, size: 60, color: "#ffffff", uppercase: true },
      },
      overlays: [
        { id: "h", type: "headline", text: "{gain}", x: 0.1, y: 0.2, style: { font: "Inter", weight: 800, size: 100, color: "#000000", uppercase: true }, box: { fill: "#facc15", radius: 20, padX: 30, padY: 20, shadow: true }, sub: { text: "IN {span}", style: { font: "Inter", weight: 700, size: 40, color: "#ffffff", uppercase: true }, fill: "#000000", position: "below" } },
        { id: "a", type: "arrow", x1: 0.2, y1: 0.8, x2: 0.8, y2: 0.2, bend: 0.55, style: "curve", color: "#ffffff", width: 14, head: "filled", headSize: 4 },
        { id: "b", type: "band", from: "end-10", to: "end", fill: "#16a34a", opacity: 0.3, border: null },
        { id: "logo", type: "image", assetId: "abc", x: 0.8, y: 0.05, w: 0.1 },
      ],
    });
    expect(style.chartType).toBe("area");
    expect(style.theme).toMatchObject({ bgKind: "radial", background2: "#111827", line: { glow: true }, area: { color2: "#000000" } });
    expect(style.theme.yAxis).toMatchObject({ prefix: null, ticks: 6, fit: "tight" });
    expect(style.theme.xAxis.dates).toBe("endpoints");
    expect(style.theme.title.font).toBe("Barlow Condensed");
    expect(style.overlays.map((o) => o.type)).toEqual(["headline", "arrow", "band"]);
    const arrow = style.overlays[1] as ArrowOverlay;
    // The old hockey-stick bend, kept as-is and drawn the old way.
    expect(arrow).toMatchObject({ curve: "hockey", bend: 0.55, shape: "curve", width: 14, head: "filled", headSize: 4 });
    // Fields the old template left out take the old app's defaults, not PubCommand's.
    const bare = fromOxfordHub({ overlays: [{ id: "a", type: "arrow", x1: 0.2, y1: 0.8, x2: 0.8, y2: 0.2 }] }).overlays[0] as ArrowOverlay;
    expect(bare).toMatchObject({ curve: "hockey", bend: 0.55, width: 14, head: "filled", headSize: 4 });
  });

  it("renders every imported template without broken numbers", () => {
    for (const starter of STARTER_TEMPLATES.filter((t) => t.slug.startsWith("oxfordhub-"))) {
      const spec = normalizeSpec({ ...defaultSpec("2024-01-01", starter.style) }, "2024-01-01");
      expect(renderChart({ spec, bars, meta }).svg).not.toMatch(/NaN|Infinity|undefined/);
    }
  });
});
