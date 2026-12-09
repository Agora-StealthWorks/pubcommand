/**
 * OxfordHub Chart Builder → PubCommand. Converts a template style from the old OxfordHub app
 * (chartbuilder.oxfordhub.app, its zod StyleSpec) into a PubCommand StyleSpec. Used once to import the
 * old house templates and the teams' own templates (oxfordhub-templates.ts). Pure; the result always goes
 * through normalizeStyle, so untrusted input stays safe.
 *
 * What does not carry over: image overlays (logos live in the old app's storage) and the old "legacy"
 * all-at-once performance switch (turned into the per-element switches).
 */
import { normalizeStyle, type StyleSpec } from "./spec";

type Obj = Record<string, unknown>;
const obj = (value: unknown): Obj => (value && typeof value === "object" && !Array.isArray(value) ? (value as Obj) : {});
const num = (value: unknown, fallback: number) => (typeof value === "number" && Number.isFinite(value) ? value : fallback);

/** Old text styles have the same shape (font, weight, size, color, uppercase, italic, glow). */
function textStyle(value: unknown): Obj {
  const s = obj(value);
  return { font: s.font, weight: s.weight, size: s.size, color: s.color, uppercase: s.uppercase, italic: s.italic, glow: s.glow ?? null };
}

/** The old app's arrow defaults, which differ from PubCommand's: an imported arrow missing a field keeps the old look. */
const OLD_ARROW = { bend: 0.55, width: 14, head: "filled", headSize: 4 } as const;

function overlay(value: unknown, perf: { legacy: boolean; boxes: boolean; arrows: boolean }): Obj | null {
  const o = obj(value);
  switch (o.type) {
    case "headline":
      return {
        ...o,
        style: textStyle(o.style),
        sub: o.sub ? { ...obj(o.sub), style: textStyle(obj(o.sub).style) } : null,
        perfColor: Boolean(o.perfColor) || (perf.legacy && perf.boxes),
      };
    case "callout":
      return { ...o, style: textStyle(o.style), variant: o.variant ?? "box", pointer: o.pointer ?? "line", perfColor: Boolean(o.perfColor) || (perf.legacy && perf.boxes) };
    case "text":
      return { ...o, style: textStyle(o.style) };
    case "arrow":
      // The old hockey-stick swoop and head, drawn the way the old app drew them (render.ts arrowGeometry).
      return {
        ...OLD_ARROW,
        ...o,
        shape: o.style ?? "curve",
        curve: "hockey",
        bend: num(o.bend, OLD_ARROW.bend),
        perfColor: Boolean(o.perfColor) || (perf.legacy && perf.arrows),
      };
    case "dot": {
      // The old label sat centered above the dot in the dot's color, 2.4× its radius.
      const radius = num(o.radius, 14);
      return { ...o, labelStyle: { size: radius * 2.4, weight: 700, color: o.color ?? "#ffffff", uppercase: false } };
    }
    case "band":
      return o;
    default:
      // Images point at the old app's files and cannot be carried over.
      return null;
  }
}

export function fromOxfordHub(value: unknown): StyleSpec {
  const s = obj(value);
  const th = obj(s.theme);
  const bg = obj(th.background);
  const line = obj(th.line);
  const area = obj(th.area);
  const grid = obj(th.grid);
  const axis = obj(th.axis);
  const plot = obj(th.plot);
  const p = obj(th.perf);
  const legacy = Boolean(p.enabled);
  const size = obj(s.size);
  const design = s.design ? obj(s.design) : { w: size.w ?? 2000, h: size.h ?? 1000 };
  let chartType = s.chartType === "candle" || s.chartType === "line" ? s.chartType : "area";
  if (chartType === "line" && area.enabled) chartType = "area";
  // PubCommand colors the line and its fill together. A fill-only switch counts only when the fill shows.
  const fillShows = num(area.topOpacity, 0.55) > 0 || num(area.bottomOpacity, 0) > 0;
  const linePerf = Boolean(line.perfColor) || (Boolean(area.perfColor) && fillShows) || (legacy && (p.line !== false || p.fill !== false));
  const anyPerf = linePerf || legacy || (Array.isArray(s.overlays) && s.overlays.some((o) => obj(o).perfColor));
  const candle = obj(th.candle);
  // PubCommand has one Up / Down pair (the candle colors); a line chart that used performance colors keeps its own.
  const upDown = chartType !== "candle" && anyPerf ? { up: p.up ?? "#22c55e", down: p.down ?? "#2563eb" } : { up: candle.up ?? "#22c55e", down: candle.down ?? "#ef4444" };
  const prefix = typeof axis.prefix === "string" ? axis.prefix : "$";
  const axisStyle = textStyle(axis.style);
  const dateStyle = textStyle(axis.dateStyle);
  const sameDates = JSON.stringify(axisStyle) === JSON.stringify(dateStyle);
  const style = {
    chartType,
    perfColors: linePerf ? "overall" : "off",
    design,
    theme: {
      background: bg.color ?? "#000000",
      background2: bg.kind && bg.kind !== "solid" ? (bg.color2 ?? bg.color) : null,
      bgKind: bg.kind ?? "solid",
      pattern: bg.pattern ?? "none",
      patternColor: bg.patternColor ?? "rgba(255,255,255,0.07)",
      header: { fill: obj(th.header).fill ?? null, align: obj(th.header).align ?? "left" },
      border: th.border ?? null,
      title: textStyle(th.title),
      subtitle: textStyle(th.subtitle),
      axis: axisStyle,
      footer: textStyle(th.footer),
      line: { color: line.color, width: line.width, smooth: line.smooth, glow: line.glow, dashed: line.dashed, gradient: Array.isArray(line.gradient) && line.gradient.length >= 2 ? line.gradient : null },
      area: { color: area.top ?? line.color, opacity: area.topOpacity ?? 0.55, color2: area.bottom ?? null, opacity2: area.bottomOpacity ?? 0 },
      candle: upDown,
      grid: { color: grid.color, width: grid.width, dashed: grid.dashed, show: grid.horizontal ?? true, vertical: grid.vertical, frame: grid.frame },
      axisSide: axis.side ?? "right",
      startAtZero: Boolean(axis.startAtZero),
      yAxis: {
        // "$" was the old default: keep PubCommand's automatic unit ($ for prices, none for ratios).
        prefix: prefix === "$" ? null : prefix,
        suffix: axis.suffix ?? "",
        min: axis.min ?? null,
        max: axis.max ?? null,
        ticks: axis.tickCount ?? 5,
        decimals: axis.decimals ?? -1,
        title: axis.title ?? "",
        line: axis.line ?? false,
        growth: axis.growth ?? null,
        // The old "Fit the data" hugged the high and low.
        fit: "tight",
      },
      xAxis: {
        dates: axis.dates ?? "auto",
        style: sameDates ? null : dateStyle,
        format: axis.dateFormat ?? "auto",
        density: axis.dateDensity ?? 1,
        title: axis.dateTitle ?? "",
      },
      padding: th.padding ?? 0.05,
      paddingSides: th.paddingSides ?? null,
      plot: plot.fill || plot.border ? { fill: plot.fill ?? null, radius: plot.radius ?? 0, border: plot.border ?? null, borderWidth: plot.borderWidth ?? 2 } : null,
      titleAccent: th.titleAccent ?? null,
    },
    overlays: (Array.isArray(s.overlays) ? s.overlays : [])
      .map((o) => overlay(o, { legacy, boxes: p.boxes !== false, arrows: p.arrows !== false }))
      .filter((o): o is Obj => o != null),
    subtitle: s.subtitle ?? "",
    footerLeft: s.footerLeft ?? "",
    footerRight: s.footerRight ?? "",
  };
  return normalizeStyle(style);
}
