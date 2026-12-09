/**
 * THE renderer: (spec, bars) → SVG string. Pure and deterministic. The editor preview, the saved-chart
 * thumbnails and every export (SVG, PNG, JPG, PDF) call it, so what you see is what you download.
 * Text is measured from the bundled font metrics (font-metrics.ts), never from a browser canvas.
 */
import { compareLines, compareTick, rebaseBars, type CompareInput, type CompareLineDrawn } from "./compare";
import { fontStack, hasItalicFile, snapWeight, type FontFamily } from "./font-catalog";
import { METRIC_CHARS, METRIC_WIDTHS } from "./font-metrics";
import type { ArrowOverlay, BandOverlay, CalloutOverlay, ChartInterval, ChartSpec, DateFormat, DotOverlay, FontWeight, HeadlineOverlay, ImageOverlay, TextOverlay, TextStyle } from "./spec";
import { computeStats, displayText, fmtPct, fmtPrice, tokenValues, type ChartBar, type SeriesStats } from "./tokens";

export const FONT_STACK = fontStack("Inter");

const CHAR_INDEX = new Map([...METRIC_CHARS].map((char, index) => [char, index]));

/** Width in px of `text` in `font` (default Inter) at `weight` and `size`. */
export function measureText(text: string, weight: FontWeight, size: number, font: FontFamily = "Inter"): number {
  const widths = METRIC_WIDTHS[`${font}|${snapWeight(font, weight)}`] ?? METRIC_WIDTHS[`Inter|${snapWeight("Inter", weight)}`] ?? [];
  let total = 0;
  for (const char of text) {
    const index = CHAR_INDEX.get(char);
    total += index == null ? 600 : (widths[index] ?? 600);
  }
  return (total / 1000) * size;
}

export function xml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

const r = (n: number) => (Math.round(n * 100) / 100).toString();

/**
 * Design units → canvas pixels. Geometric mean of the axis ratios keeps visual weight on square and
 * story formats; capped at 1.4× the width ratio so text never outgrows a narrow canvas.
 */
export function scaleFactor(spec: Pick<ChartSpec, "size" | "design">): number {
  const kw = spec.size.w / spec.design.w;
  const kh = spec.size.h / spec.design.h;
  return Math.min(kw * 1.4, Math.sqrt(kw * kh));
}

export type ChartMeta = {
  ticker: string;
  name: string;
  source: string;
  unit: string;
};

export type Rect = { x: number; y: number; w: number; h: number };

export type ChartLayout = {
  width: number;
  height: number;
  k: number;
  plot: Rect;
  yMin: number;
  yMax: number;
  ticks: number[];
  step: number;
  /** x of bar i. */
  x: (index: number) => number;
  /** y of a price. */
  y: (value: number) => number;
};

// ----------------------------------------------------------------------------- rich text

const SYMBOLS = /[→←↑↓▶►◀»«★✓✔•↗↘▲▼]/;
const SYMBOLS_SPLIT = /([→←↑↓▶►◀»«★✓✔•↗↘▲▼]+)/;

type Piece = { t: string; font: FontFamily; weight: number };

/**
 * A line as runs of one font and weight: `**bold**` runs are set heavier, and arrows and symbols the family
 * lacks are set in Inter. resvg picks one face per <text>, so each run becomes its own element.
 */
function pieces(text: string, style: TextStyle): Piece[] {
  const font = style.font ?? "Inter";
  const base = snapWeight(font, style.weight);
  const out: Piece[] = [];
  text.split("**").forEach((segment, index) => {
    if (!segment) return;
    const weight = index % 2 === 1 ? snapWeight(font, base < 600 ? 800 : 900) : base;
    for (const part of font === "Inter" ? [segment] : segment.split(SYMBOLS_SPLIT)) {
      if (!part) continue;
      if (font !== "Inter" && SYMBOLS.test(part)) out.push({ t: part, font: "Inter", weight: snapWeight("Inter", weight) });
      else out.push({ t: part, font, weight });
    }
  });
  return out.length ? out : [{ t: "", font, weight: base }];
}

/** Width of one line as drawn (bold runs and symbol fallbacks included). */
export function measureLine(text: string, style: TextStyle, size: number): number {
  return pieces(text, style).reduce((sum, piece) => sum + measureText(piece.t, piece.weight, size, piece.font), 0);
}

/** Per-render state: <defs> to collect and id prefixing. */
type Ctx = { defs: string[]; id: (name: string) => string; glows: Map<string, string> };

function glowFilter(ctx: Ctx, color: string): string {
  let id = ctx.glows.get(color);
  if (!id) {
    id = ctx.id(`glow${ctx.glows.size}`);
    ctx.glows.set(color, id);
    ctx.defs.push(
      `<filter id="${id}" x="-30%" y="-60%" width="160%" height="220%"><feGaussianBlur in="SourceAlpha" stdDeviation="14" result="b"/><feFlood flood-color="${color}" flood-opacity="0.85"/><feComposite in2="b" operator="in" result="g"/><feMerge><feMergeNode in="g"/><feMergeNode in="g"/><feMergeNode in="SourceGraphic"/></feMerge></filter>`,
    );
  }
  return id;
}

/** Italic in a face with no italic file: slanted by a transform, so the preview, PNG and PDF all match. */
function fauxItalic(piece: Piece, style: TextStyle): boolean {
  return Boolean(style.italic) && !hasItalicFile(piece.font, piece.weight);
}

/** x/y attributes for text at (x, y), slanted when the face has no italic. */
function placeAttrs(x: number, y: number, slant: boolean): string {
  return slant ? `x="0" y="0" transform="translate(${r(x)} ${r(y)}) skewX(-12)"` : `x="${r(x)}" y="${r(y)}"`;
}

function pieceAttrs(piece: Piece, style: TextStyle, size: number, ctx: Ctx | null): string {
  const italic = style.italic && !fauxItalic(piece, style) ? ` font-style="italic"` : "";
  const glow = style.glow && ctx ? ` filter="url(#${glowFilter(ctx, style.glow)})"` : "";
  return `font-family="${fontStack(piece.font)}" font-size="${r(size)}" font-weight="${piece.weight}"${italic} fill="${style.color}"${glow}`;
}

/** Plain attributes for one-piece text in a style (legend, placeholders). */
function textAttrs(style: TextStyle, size: number, ctx: Ctx | null = null): string {
  const font = style.font ?? "Inter";
  return pieceAttrs({ t: "", font, weight: snapWeight(font, style.weight) }, style, size, ctx);
}

/** One line of text at (x, baseline y). Uppercasing is the caller's job. */
function textLine(text: string, x: number, y: number, style: TextStyle, size: number, anchor: "start" | "middle" | "end" | null, ctx: Ctx | null): string {
  const runs = pieces(text, style);
  const anchorAttr = anchor ? ` text-anchor="${anchor}"` : "";
  if (runs.length === 1) {
    const run = runs[0] as Piece;
    return `<text ${placeAttrs(x, y, fauxItalic(run, style))}${anchorAttr} ${pieceAttrs(run, style, size, ctx)}>${xml(run.t)}</text>`;
  }
  const widths = runs.map((run) => measureText(run.t, run.weight, size, run.font));
  const total = widths.reduce((a, b) => a + b, 0);
  let cx = anchor === "middle" ? x - total / 2 : anchor === "end" ? x - total : x;
  return runs
    .map((run, index) => {
      const el = `<text ${placeAttrs(cx, y, fauxItalic(run, style))} xml:space="preserve" ${pieceAttrs(run, style, size, ctx)}>${xml(run.t)}</text>`;
      cx += widths[index] as number;
      return el;
    })
    .join("");
}

// ----------------------------------------------------------------------------- scales

/** Clean steps: 1, 2, 2.5, 5 × 10^n. With `fixed` the axis runs exactly min → max (a typed range). */
export function niceTicks(min: number, max: number, count = 5, fixed = false): { lo: number; hi: number; step: number; ticks: number[] } {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return { lo: 0, hi: 1, step: 0.25, ticks: [0, 0.25, 0.5, 0.75, 1] };
  if (max - min < 1e-12) {
    const pad = Math.abs(max) * 0.05 || 1;
    min -= pad;
    max += pad;
  }
  const rough = (max - min) / Math.max(1, count - 1);
  const power = Math.pow(10, Math.floor(Math.log10(rough)));
  const step = ([1, 2, 2.5, 5, 10].map((m) => m * power).find((candidate) => candidate >= rough) ?? 10 * power) as number;
  if (fixed) {
    const ticks: number[] = [];
    for (let v = Math.ceil(min / step - 1e-9) * step; v <= max + step * 1e-9; v += step) ticks.push(Number(v.toPrecision(12)));
    return { lo: min, hi: max, step, ticks };
  }
  const lo = Math.floor(min / step + 1e-9) * step;
  const hi = Math.ceil(max / step - 1e-9) * step;
  const ticks: number[] = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Number(v.toPrecision(12)));
  return { lo, hi, step, ticks };
}

/** A price label: prefix, the number (decimals from the step, or fixed), suffix. */
export function formatTick(value: number, step: number, unit: string, suffix = "", fixedDecimals = -1): string {
  const decimals = fixedDecimals >= 0 ? fixedDecimals : step >= 1 ? 0 : Math.min(6, Math.ceil(-Math.log10(step) - 1e-9));
  const fixed = Math.abs(value) < 1e-12 ? 0 : value;
  return `${unit}${fixed.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}${suffix}`;
}

type DateTick = { index: number; label: string };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const ET_TIME = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });
const ET_DAY = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "short", day: "numeric" });
const ET_DAY_LONG = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "long", day: "numeric" });
const ET_DATE_NUM = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", day: "numeric" });

function isIntraday(bars: readonly ChartBar[]): boolean {
  const first = bars[0] as ChartBar;
  const last = bars[bars.length - 1] as ChartBar;
  return (last.t - first.t) / Math.max(1, bars.length - 1) < 20 * 3_600_000 && last.t - first.t < 40 * 86_400_000 && bars.some((bar) => bar.t % 86_400_000 !== 0);
}

const yy = (d: Date) => `'${String(d.getUTCFullYear()).slice(2)}`;

function dayLabel(d: Date, format: DateFormat): string {
  if (format === "day") return String(d.getUTCDate());
  if (format === "long") return `${MONTHS_LONG[d.getUTCMonth()]} ${d.getUTCDate()}`;
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

/**
 * Labels at calendar boundaries (new year, quarter, month, day), the finest that fits `maxLabels`.
 * format: auto = 2024 / Jan '24 · short = '24 / Jan (the year at January) · long = 2024 / January 2024 ·
 * day = day numbers.
 */
export function dateTicks(bars: readonly ChartBar[], maxLabels: number, format: DateFormat = "auto"): DateTick[] {
  if (bars.length < 2) return [];
  const first = bars[0] as ChartBar;
  const last = bars[bars.length - 1] as ChartBar;
  if (isIntraday(bars)) {
    const fmtDay = (t: number) => (format === "day" ? ET_DATE_NUM.format(t) : format === "long" ? ET_DAY_LONG.format(t) : ET_DAY.format(t));
    const ticks: DateTick[] = [];
    for (let i = 1; i < bars.length; i += 1) {
      if (ET_DAY.format((bars[i] as ChartBar).t) !== ET_DAY.format((bars[i - 1] as ChartBar).t)) ticks.push({ index: i, label: fmtDay((bars[i] as ChartBar).t) });
    }
    if (ticks.length >= 2) return thin(ticks, maxLabels);
    const hours: DateTick[] = [];
    for (let i = 0; i < bars.length; i += Math.max(1, Math.ceil(bars.length / Math.max(2, maxLabels)))) hours.push({ index: i, label: ET_TIME.format((bars[i] as ChartBar).t) });
    return hours;
  }
  const spanDays = (last.t - first.t) / 86_400_000;
  const monthLabel = (d: Date): string => {
    if (format === "long") return `${MONTHS_LONG[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
    if (format === "short") return d.getUTCMonth() === 0 ? yy(d) : (MONTHS[d.getUTCMonth()] as string);
    return spanDays > 330 || d.getUTCMonth() === 0 ? `${MONTHS[d.getUTCMonth()]} ${yy(d)}` : (MONTHS[d.getUTCMonth()] as string);
  };
  const yearLabel = (d: Date) => (format === "short" ? yy(d) : String(d.getUTCFullYear()));
  const units: Array<{ key: (d: Date) => number; label: (d: Date) => string }> = [
    { key: (d) => Math.floor(d.getTime() / 86_400_000), label: (d) => dayLabel(d, format) },
    { key: (d) => Math.floor((d.getTime() / 86_400_000 + 3) / 7), label: (d) => dayLabel(d, format) },
    ...[1, 3, 6].map((step) => ({ key: (d: Date) => Math.floor((d.getUTCFullYear() * 12 + d.getUTCMonth()) / step), label: monthLabel })),
    ...[1, 2, 5, 10, 20].map((step) => ({ key: (d: Date) => Math.floor(d.getUTCFullYear() / step), label: yearLabel })),
  ];
  for (const unit of units) {
    const ticks: DateTick[] = [];
    for (let i = 1; i < bars.length; i += 1) {
      const d = new Date((bars[i] as ChartBar).t);
      if (unit.key(d) !== unit.key(new Date((bars[i - 1] as ChartBar).t))) ticks.push({ index: i, label: unit.label(d) });
    }
    if (ticks.length >= 1 && ticks.length <= maxLabels) return ticks;
  }
  return [];
}

/** The first or last date of the chart, for "endpoints" date labels. */
export function endpointLabel(bars: readonly ChartBar[], index: number, format: DateFormat): string {
  const bar = bars[index] as ChartBar;
  if (isIntraday(bars)) {
    const sameDay = ET_DAY.format((bars[0] as ChartBar).t) === ET_DAY.format((bars[bars.length - 1] as ChartBar).t);
    return sameDay ? ET_TIME.format(bar.t) : `${format === "long" ? ET_DAY_LONG.format(bar.t) : ET_DAY.format(bar.t)} ${ET_TIME.format(bar.t)}`;
  }
  const d = new Date(bar.t);
  const spanYears = ((bars[bars.length - 1] as ChartBar).t - (bars[0] as ChartBar).t) / (365.25 * 86_400_000);
  if (format === "day") return String(d.getUTCDate());
  if (format === "short") return spanYears >= 2 ? yy(d) : `${MONTHS[d.getUTCMonth()]} ${yy(d)}`;
  if (format === "long") return `${MONTHS_LONG[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
  return spanYears >= 2 ? String(d.getUTCFullYear()) : `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
}

function thin(ticks: DateTick[], maxLabels: number): DateTick[] {
  if (ticks.length <= maxLabels) return ticks;
  const every = Math.ceil(ticks.length / maxLabels);
  return ticks.filter((_tick, index) => index % every === 0);
}

/**
 * Index of the bar for "start" | "end" | "high" | "low" | "end-15" / "start+10" (bars from that end) |
 * YYYY-MM-DD (nearest bar). -1 if none.
 */
export function barIndex(bars: readonly ChartBar[], at: string): number {
  if (!bars.length) return -1;
  if (at === "start") return 0;
  if (at === "end") return bars.length - 1;
  const rel = /^(start|end)([+-]\d+)$/.exec(at);
  if (rel) {
    const index = (rel[1] === "start" ? 0 : bars.length - 1) + Number(rel[2]);
    return Math.max(0, Math.min(bars.length - 1, index));
  }
  if (at === "high" || at === "low") {
    let best = 0;
    for (let i = 1; i < bars.length; i += 1) {
      const c = (bars[i] as ChartBar).c;
      const b = (bars[best] as ChartBar).c;
      if (at === "high" ? c > b : c < b) best = i;
    }
    return best;
  }
  const t = Date.parse(`${at}T00:00:00Z`);
  if (!Number.isFinite(t)) return -1;
  let best = 0;
  for (let i = 1; i < bars.length; i += 1) {
    if (Math.abs((bars[i] as ChartBar).t - t) < Math.abs((bars[best] as ChartBar).t - t)) best = i;
  }
  return best;
}

// ----------------------------------------------------------------------------- layout

function textLines(text: string, style: TextStyle): string[] {
  const shown = style.uppercase ? text.toUpperCase() : text;
  return shown.split(/\r?\n/).slice(0, 8);
}

/** Outer padding per side, in px. */
function paddings(spec: ChartSpec): { top: number; right: number; bottom: number; left: number } {
  const base = Math.min(spec.size.w, spec.size.h);
  const t = spec.theme;
  const sides = t.paddingSides;
  return {
    top: (sides?.top ?? t.padding) * base,
    right: (sides?.right ?? t.padding) * base,
    bottom: (sides?.bottom ?? t.padding) * base,
    left: (sides?.left ?? t.padding) * base,
  };
}

function headerHeights(spec: ChartSpec, k: number, title: string, subtitle: string, legend = false) {
  const titleSize = spec.theme.title.size * k;
  const subtitleSize = spec.theme.subtitle.size * k;
  const legendSize = spec.theme.axis.size * k;
  let height = 0;
  if (title) height += titleSize * 1.1;
  if (subtitle) height += subtitleSize * 1.35;
  const legendTop = height;
  if (legend) height += legendSize * 1.9;
  // A title band runs a little below the text.
  const band = spec.theme.header.fill && (title || subtitle) ? titleSize * 0.35 : 0;
  return { titleSize, subtitleSize, legendSize, legendTop, height: height + band, band };
}

/** True when an intraday bar is outside the regular New York session (pre-market or after-hours). */
export function isExtendedBar(t: number, interval: ChartInterval): boolean {
  const [hour = 0, minute = 0] = ET_HM.format(t).split(":").map(Number);
  const minutes = hour * 60 + minute;
  // Hourly bars stamped 9:00 carry the 9:30 open, so 9:00-15:00 are the regular hours.
  if (interval === "hour") return hour < 9 || hour > 15;
  return minutes < 9 * 60 + 30 || minutes >= 16 * 60;
}

const ET_HM = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit", hourCycle: "h23" });

/** Footer text with the data source taken out ("Source: {source}." and any bare {source}), for `hideSource`. */
export function withoutSource(text: string): string {
  return text
    .replace(/(data\s+)?source:?\s*\{source\}[.;,]?\s*/gi, "")
    .replace(/\{source\}/gi, "")
    .trim();
}

/** Runs of consecutive extended-hours bars, as [firstIndex, lastIndex]. */
export function extendedRuns(bars: readonly ChartBar[], interval: ChartInterval): Array<[number, number]> {
  const runs: Array<[number, number]> = [];
  let start = -1;
  bars.forEach((bar, index) => {
    const out = isExtendedBar(bar.t, interval);
    if (out && start < 0) start = index;
    if (!out && start >= 0) {
      runs.push([start, index - 1]);
      start = -1;
    }
  });
  if (start >= 0) runs.push([start, bars.length - 1]);
  return runs;
}

export type LayoutOptions = {
  /** More values the y axis must fit (compare lines). */
  extraValues?: readonly number[];
  /** Tick label override (compare mode's % axis). */
  tickLabel?: (value: number, step: number) => string;
  /** Reserve a legend row under the subtitle. */
  legend?: boolean;
};

/** The style of the date labels: the x-axis style, or the axis style. */
function dateStyleOf(spec: ChartSpec): TextStyle {
  return spec.theme.xAxis.style ?? spec.theme.axis;
}

/** The price label for a tick, with the y-axis prefix / suffix / decimals. */
function priceTickLabel(spec: ChartSpec, meta: ChartMeta, growth: boolean) {
  const y = spec.theme.yAxis;
  const prefix = y.prefix ?? (growth ? "$" : meta.unit);
  return (value: number, step: number) => formatTick(value, step, prefix, y.suffix, y.decimals);
}

/** Room under the plot for the date labels and the date-axis title. */
function dateBandHeight(spec: ChartSpec, k: number): number {
  const t = spec.theme;
  const axisSize = t.axis.size * k;
  const dateSize = dateStyleOf(spec).size * k;
  const dates = t.xAxis.dates === "none" ? axisSize * 0.6 : Math.max(axisSize, dateSize) * 1.6;
  return dates + (t.xAxis.title ? dateSize * 0.85 * 1.6 : 0);
}

export function chartLayout(spec: ChartSpec, bars: readonly ChartBar[], meta: ChartMeta, texts?: { title: string; subtitle: string; footer: boolean }, options: LayoutOptions = {}): ChartLayout {
  const W = spec.size.w;
  const H = spec.size.h;
  const k = scaleFactor(spec);
  const t = spec.theme;
  const pad = paddings(spec);
  const axisSize = t.axis.size * k;
  const header = headerHeights(spec, k, texts?.title ?? spec.title, texts?.subtitle ?? spec.subtitle, options.legend);
  const footerH = (texts?.footer ?? true) ? t.footer.size * k * 1.6 : 0;
  const ranged = (spec.chartType === "candle" || spec.chartType === "ohlc") && !options.extraValues;
  const values = [...bars.flatMap((bar) => (ranged ? [bar.h, bar.l] : [bar.c])), ...(options.extraValues ?? [])];
  const y = t.yAxis;
  const custom = !options.extraValues && y.min != null && y.max != null && y.max > y.min;
  let scale: ReturnType<typeof niceTicks>;
  if (custom) {
    scale = niceTicks(y.min as number, y.max as number, y.ticks, true);
  } else {
    let min = values.length ? Math.min(...values) : 0;
    const max = values.length ? Math.max(...values) : 1;
    if (t.startAtZero && min > 0) min = 0;
    const span = max - min || Math.abs(max) || 1;
    // Tight: the axis hugs the high and low (4% margin) and labels the clean values inside.
    scale =
      y.fit === "tight" && !t.startAtZero
        ? niceTicks(min - span * 0.04, max + span * 0.04, y.ticks, true)
        : niceTicks(t.startAtZero && min === 0 ? 0 : min - span * 0.03, max + span * 0.03, y.ticks);
  }
  const label = options.tickLabel ?? priceTickLabel(spec, meta, Boolean(y.growth));
  const yTitleW = y.title && t.axisSide !== "none" ? axisSize * 0.85 * 1.5 : 0;
  const labelW = t.axisSide === "none" ? 0 : Math.max(...scale.ticks.map((tick) => measureLine(label(tick, scale.step), t.axis, axisSize))) + axisSize * 0.7 + yTitleW;
  const inset = t.plot ? axisSize * 0.9 : 0;
  const top = pad.top + header.height + axisSize * 1.1 + inset;
  const bottom = H - pad.bottom - footerH - dateBandHeight(spec, k) - inset;
  const left = pad.left + inset + (t.axisSide === "left" ? labelW : 0);
  const right = W - pad.right - inset - (t.axisSide === "right" ? labelW : 0);
  const plot: Rect = { x: left, y: top, w: Math.max(10, right - left), h: Math.max(10, bottom - top) };
  const n = bars.length;
  const yMin = scale.lo;
  const yMax = scale.hi;
  return {
    width: W,
    height: H,
    k,
    plot,
    yMin,
    yMax,
    ticks: scale.ticks,
    step: scale.step,
    // Candles and OHLC bars sit in equal slots so the first and last bodies stay inside the plot.
    x: (index) => (ranged ? plot.x + (plot.w / Math.max(1, n)) * (index + 0.5) : plot.x + (n <= 1 ? plot.w / 2 : (index / (n - 1)) * plot.w)),
    y: (value) => plot.y + plot.h - ((value - yMin) / (yMax - yMin || 1)) * plot.h,
  };
}

// ----------------------------------------------------------------------------- performance colors

/**
 * Elements that follow the move (their own `perfColor`) take the Up color on a gain and Down on a loss.
 * A losing arrow that pointed up is mirrored to point down.
 */
export function applyPerfColors(spec: ChartSpec, gainPct: number | null | undefined): ChartSpec {
  if (gainPct == null || !Number.isFinite(gainPct) || !spec.overlays.some((overlay) => "perfColor" in overlay && overlay.perfColor)) return spec;
  const color = gainPct >= 0 ? spec.theme.candle.up : spec.theme.candle.down;
  const out = structuredClone(spec);
  for (const o of out.overlays) {
    if (!("perfColor" in o) || !o.perfColor) continue;
    if (o.type === "headline") {
      if (o.box) {
        o.box.fill = color;
        o.style.color = readableOn(color, o.style.color);
      } else o.style.color = color;
    } else if (o.type === "callout") {
      if (o.variant === "box") {
        o.fill = color;
        o.style.color = readableOn(color, o.style.color);
      } else o.style.color = color;
      o.lineColor = color;
    } else if (o.type === "dot") {
      o.color = color;
    } else if (o.type === "arrow") {
      o.color = color;
      if (gainPct < 0 && o.y2 < o.y1) {
        const top = o.y2;
        const bottom = o.y1;
        o.y1 = Math.min(bottom - 0.1, top + 0.12);
        o.y2 = bottom;
        o.x1 = Math.max(o.x1, (o.x1 + o.x2) / 2 - 0.05);
      }
    }
  }
  return out;
}

function luminance(color: string): number | null {
  const m = /^#([0-9a-f]{6})/i.exec(color);
  if (!m) return null;
  const ch = [0, 2, 4]
    .map((i) => parseInt((m[1] as string).slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
  return 0.2126 * (ch[0] as number) + 0.7152 * (ch[1] as number) + 0.0722 * (ch[2] as number);
}

/** Readable text on a fill: keep the current color if it contrasts, else white or near-black. */
export function readableOn(fill: string, current: string): string {
  const lf = luminance(fill);
  const lc = luminance(current);
  if (lf == null) return current;
  const ratio = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  if (lc != null && ratio(lf, lc) >= 4.5) return current;
  return ratio(lf, 1) >= ratio(lf, 0) ? "#ffffff" : "#0b1a3d";
}

// ----------------------------------------------------------------------------- render

export type RenderInput = {
  spec: ChartSpec;
  bars: readonly ChartBar[];
  meta: ChartMeta;
  /** Where an image overlay's asset lives: a URL in the browser, a data: URI on the server. */
  imageHref?: (assetId: string) => string | null;
  /** Prefix for gradient ids, so several charts can share one HTML page. */
  idPrefix?: string;
  /** Bars for spec.data.compare, in the same order. Without them the chart draws the main line alone. */
  compare?: readonly CompareInput[];
};

export type RenderResult = { svg: string; stats: SeriesStats | null; tokens: Record<string, string>; layout: ChartLayout; compare: CompareLineDrawn[] };

/** {gain2}, {name2}, {ticker2}, {end2} ... for compare lines 1-4 (numbered from 2; the main line is 1). */
export function compareTokens(lines: readonly CompareLineDrawn[], pctDecimals: number): Record<string, string> {
  const out: Record<string, string> = {};
  lines.forEach((line, index) => {
    const n = index + 2;
    out[`ticker${n}`] = line.symbol;
    out[`name${n}`] = line.label;
    if (line.stats) {
      out[`gain${n}`] = fmtPct(line.stats.gainPct, pctDecimals);
      out[`start${n}`] = fmtPrice(line.stats.first);
      out[`end${n}`] = fmtPrice(line.stats.last);
    }
  });
  return out;
}

/** Group bar-to-bar steps into runs of the same direction: [fromIndex, toIndex, up]. */
export function directionRuns(values: readonly number[]): Array<[number, number, boolean]> {
  const runs: Array<[number, number, boolean]> = [];
  for (let i = 1; i < values.length; i += 1) {
    const up = (values[i] as number) >= (values[i - 1] as number);
    const last = runs[runs.length - 1];
    if (last && last[2] === up && last[1] === i - 1) last[1] = i;
    else runs.push([i - 1, i, up]);
  }
  return runs;
}

/** Shrink a single line until it fits `maxWidth`. */
function fitSize(text: string, style: TextStyle, size: number, maxWidth: number): number {
  const width = measureLine(text, style, size);
  return width > maxWidth && width > 0 ? Math.max(size * 0.4, size * (maxWidth / width)) : size;
}

function anchorFor(align: "left" | "center" | "right"): "start" | "middle" | "end" {
  return align === "center" ? "middle" : align === "right" ? "end" : "start";
}

type Block = { width: number; height: number; size: number; lines: string[]; lineHeight: number; capOffset: number; style: TextStyle };

function block(text: string, style: TextStyle, k: number, lineHeight = 1.08): Block {
  const size = style.size * k;
  const lines = textLines(text, style);
  const lh = size * lineHeight;
  const width = Math.max(1, ...lines.map((line) => measureLine(line, style, size)));
  const ink = lines.some((line) => /[gjpqy,()]/.test(line)) ? 0.93 : 0.74;
  return { width, height: (lines.length - 1) * lh + size * ink, size, lines, lineHeight: lh, capOffset: size * 0.74, style };
}

/** Lines of a block, aligned within its width starting at x. */
function blockText(b: Block, x: number, top: number, align: "left" | "center" | "right", ctx: Ctx, width = b.width): string {
  const anchorX = align === "center" ? x + width / 2 : align === "right" ? x + width : x;
  return b.lines.map((line, index) => textLine(line, anchorX, top + b.capOffset + index * b.lineHeight, b.style, b.size, anchorFor(align), ctx)).join("");
}

/** Catmull-Rom through the points as cubic Béziers: a smoothed line. */
function smoothPath(points: Array<[number, number]>): string {
  if (points.length < 3) return straightPath(points);
  let d = `M${r(points[0]![0])} ${r(points[0]![1])}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[i - 1] ?? points[i]!;
    const p1 = points[i]!;
    const p2 = points[i + 1]!;
    const p3 = points[i + 2] ?? p2;
    d += `C${r(p1[0] + (p2[0] - p0[0]) / 6)} ${r(p1[1] + (p2[1] - p0[1]) / 6)} ${r(p2[0] - (p3[0] - p1[0]) / 6)} ${r(p2[1] - (p3[1] - p1[1]) / 6)} ${r(p2[0])} ${r(p2[1])}`;
  }
  return d;
}

function straightPath(points: Array<[number, number]>): string {
  return points.map((p, i) => `${i ? "L" : "M"}${r(p[0])} ${r(p[1])}`).join("");
}

/** Bars scaled so the first close equals `amount`: what an investment made at the start would be worth. */
function growthBars(bars: readonly ChartBar[], amount: number): ChartBar[] {
  const base = bars.find((bar) => bar.c > 0)?.c ?? 1;
  const f = (v: number) => (v / base) * amount;
  return bars.map((bar) => ({ t: bar.t, o: f(bar.o), h: f(bar.h), l: f(bar.l), c: f(bar.c) }));
}

export function renderChart(input: RenderInput): RenderResult {
  const { bars, meta } = input;
  const stats = computeStats(bars);
  const spec = applyPerfColors(input.spec, stats?.gainPct);
  const ctx: Ctx = { defs: [], id: (name: string) => `${input.idPrefix ?? "c"}-${name}`, glows: new Map() };
  const id = ctx.id;
  const defs = ctx.defs;
  const comparing = spec.data.compare.length > 0 && (input.compare?.length ?? 0) > 0 && bars.length >= 2;
  const mode = spec.data.compareMode;
  const lines = comparing ? compareLines(bars, input.compare ?? [], mode) : [];
  const t = spec.theme;
  const growth = !comparing && t.yAxis.growth ? t.yAxis.growth : null;
  // Compare mode draws rebased values and growth-of-$N draws dollars; every figure still comes from the raw closes.
  const drawn = comparing ? rebaseBars(bars, mode) : growth ? growthBars(bars, growth) : bars;
  const tokens = {
    ...tokenValues(stats, { ticker: meta.ticker, name: meta.name, source: meta.source, unit: meta.unit, pctDecimals: spec.pctDecimals }),
    ...compareTokens(lines, spec.pctDecimals),
  };
  const show = (text: string) => displayText(text, tokens, stats?.gainPct, spec.lossWord);
  const W = spec.size.w;
  const H = spec.size.h;
  const title = show(spec.title).trim();
  const subtitle = show(spec.subtitle).trim();
  const footerLeft = show(spec.hideSource ? withoutSource(spec.footerLeft) : spec.footerLeft || "Source: {source}").trim();
  const footerRight = show(spec.hideSource ? withoutSource(spec.footerRight) : spec.footerRight).trim();
  const tickLabel = comparing ? (value: number, step: number) => compareTick(value, step, mode) : priceTickLabel(spec, meta, Boolean(growth));
  const layout = chartLayout(spec, drawn, meta, { title, subtitle, footer: Boolean(footerLeft || footerRight) }, comparing
    ? { extraValues: lines.flatMap((line) => line.values.filter((value): value is number => value != null)), tickLabel, legend: true }
    : { tickLabel });
  const { k, plot } = layout;
  const pad = paddings(spec);
  const axisSize = t.axis.size * k;
  const dateStyle = dateStyleOf(spec);
  const dateSize = dateStyle.size * k;
  const parts: string[] = [];

  // Background: solid or a gradient, an optional texture, an optional border.
  const bg2 = t.background2 ?? t.background;
  if (t.bgKind === "radial") {
    defs.push(`<radialGradient id="${id("bg")}" cx="50%" cy="50%" r="75%"><stop offset="0" stop-color="${bg2}"/><stop offset="1" stop-color="${t.background}"/></radialGradient>`);
  } else if (t.bgKind === "linear" || t.bgKind === "diagonal") {
    defs.push(`<linearGradient id="${id("bg")}" x1="0" y1="0" x2="${t.bgKind === "diagonal" ? 1 : 0}" y2="1"><stop offset="0" stop-color="${t.background}"/><stop offset="1" stop-color="${bg2}"/></linearGradient>`);
  }
  parts.push(`<rect width="${W}" height="${H}" fill="${t.bgKind === "solid" ? t.background : `url(#${id("bg")})`}"/>`);
  if (t.pattern !== "none") {
    const sp = r(Math.min(W, H) * 0.014);
    const cell =
      t.pattern === "dots"
        ? `<circle cx="${r(Number(sp) / 2)}" cy="${r(Number(sp) / 2)}" r="${r(Number(sp) * 0.16)}" fill="${t.patternColor}"/>`
        : `<path d="M${sp} 0L0 0L0 ${sp}" fill="none" stroke="${t.patternColor}" stroke-width="1"/>`;
    defs.push(`<pattern id="${id("pat")}" width="${sp}" height="${sp}" patternUnits="userSpaceOnUse">${cell}</pattern>`);
    parts.push(`<rect width="${W}" height="${H}" fill="url(#${id("pat")})"/>`);
  }
  if (t.border) parts.push(`<rect x="1" y="1" width="${W - 2}" height="${H - 2}" fill="none" stroke="${t.border}" stroke-width="2"/>`);

  // Header: optional band, accent bar, title, subtitle (left or centered).
  const header = headerHeights(spec, k, title, subtitle, comparing);
  if (header.band) parts.push(`<rect data-band="header" x="0" y="0" width="${W}" height="${r(pad.top + header.height)}" fill="${t.header.fill}"/>`);
  const centered = t.header.align === "center";
  let cursor = pad.top;
  const accentW = t.titleAccent && !centered ? header.titleSize * 0.14 : 0;
  const textX = centered ? W / 2 : pad.left + (accentW ? accentW + header.titleSize * 0.3 : 0);
  const maxTitleW = centered ? W - pad.left - pad.right : W - textX - pad.right;
  const headAnchor = centered ? "middle" : null;
  if (title) {
    const lineTitle = t.title.uppercase ? title.toUpperCase() : title;
    const size = fitSize(lineTitle, t.title, header.titleSize, maxTitleW);
    if (accentW) parts.push(`<rect x="${r(pad.left)}" y="${r(cursor + size * 0.05)}" width="${r(accentW)}" height="${r(size * 0.82)}" rx="${r(accentW / 3)}" fill="${t.titleAccent}"/>`);
    parts.push(textLine(lineTitle, textX, cursor + size * 0.8, t.title, size, headAnchor, ctx));
    cursor += header.titleSize * 1.1;
  }
  if (subtitle) {
    const line = t.subtitle.uppercase ? subtitle.toUpperCase() : subtitle;
    const size = fitSize(line, t.subtitle, header.subtitleSize, maxTitleW);
    parts.push(textLine(line, textX, cursor + size * 1.0, t.subtitle, size, headAnchor, ctx));
  }

  // Legend (compare mode): a swatch, the name and the line's own total change.
  if (comparing) {
    const size = header.legendSize;
    const y = pad.top + header.legendTop + size * 1.25;
    const entries = [
      { label: meta.name || meta.ticker, color: lineColorFor(spec, stats), gain: stats ? fmtPct(stats.gainPct, spec.pctDecimals) : "" },
      ...lines.map((line) => ({ label: line.label, color: line.color, gain: line.stats ? fmtPct(line.stats.gainPct, spec.pctDecimals) : "" })),
    ];
    const legendStyle: TextStyle = { ...t.axis, weight: 700, glow: null };
    let x = centered ? pad.left : textX;
    for (const entry of entries) {
      const text = entry.gain ? `${entry.label} ${entry.gain.startsWith("-") ? "" : "+"}${entry.gain}` : entry.label;
      const swatch = size * 1.1;
      const width = swatch + size * 0.4 + measureLine(text, legendStyle, size);
      if (x + width > W - pad.right && x > textX) break;
      parts.push(`<rect x="${r(x)}" y="${r(y - size * 0.45)}" width="${r(swatch)}" height="${r(Math.max(2, size * 0.22))}" rx="${r(size * 0.1)}" fill="${entry.color}"/>`);
      parts.push(textLine(text, x + swatch + size * 0.4, y, legendStyle, size, null, ctx));
      x += width + size * 1.2;
    }
  }

  // Plot card: fill and/or border around the plot and its date labels.
  if (t.plot && (t.plot.fill || t.plot.border)) {
    const inset = axisSize * 0.9;
    const card = { x: pad.left, y: plot.y - inset, w: W - pad.left - pad.right, h: plot.h + inset * 2 + dateBandHeight(spec, k) };
    const stroke = t.plot.border ? ` stroke="${t.plot.border}" stroke-width="${r(t.plot.borderWidth * k)}"` : "";
    parts.push(`<rect data-plot-card="1" x="${r(card.x)}" y="${r(card.y)}" width="${r(card.w)}" height="${r(card.h)}" rx="${r(t.plot.radius * k)}" fill="${t.plot.fill ?? "none"}"${stroke}/>`);
  }

  const date = dateLabels(spec, bars, layout, dateStyle, dateSize, W, pad.right);

  if (bars.length >= 2) {
    // Grid and price labels
    const gridW = Math.max(0.5, t.grid.width * k);
    const dash = t.grid.dashed ? ` stroke-dasharray="${r(gridW * 4)} ${r(gridW * 4)}"` : "";
    for (const tick of layout.ticks) {
      const y = layout.y(tick);
      if (t.grid.show) parts.push(`<line x1="${r(plot.x)}" y1="${r(y)}" x2="${r(plot.x + plot.w)}" y2="${r(y)}" stroke="${t.grid.color}" stroke-width="${r(gridW)}"${dash}/>`);
      if (t.axisSide !== "none") {
        const label = tickLabel(tick, layout.step);
        const x = t.axisSide === "right" ? plot.x + plot.w + axisSize * 0.5 : plot.x - axisSize * 0.5;
        parts.push(textLine(label, x, y + axisSize * 0.36, t.axis, axisSize, t.axisSide === "right" ? "start" : "end", ctx));
      }
    }
    if (t.grid.vertical) {
      for (const x of date.gridX) parts.push(`<line data-grid="v" x1="${r(x)}" y1="${r(plot.y)}" x2="${r(x)}" y2="${r(plot.y + plot.h)}" stroke="${t.grid.color}" stroke-width="${r(gridW)}"${dash}/>`);
    }
    if (t.grid.frame) parts.push(`<rect data-grid="frame" x="${r(plot.x)}" y="${r(plot.y)}" width="${r(plot.w)}" height="${r(plot.h)}" fill="none" stroke="${t.grid.color}" stroke-width="${r(gridW)}"/>`);
    if (t.yAxis.line && t.axisSide !== "none") {
      const lw = Math.max(2, gridW * 1.5);
      const xr = t.axisSide === "left" ? plot.x : plot.x + plot.w;
      parts.push(`<line data-axis-line="y" x1="${r(xr)}" y1="${r(plot.y)}" x2="${r(xr)}" y2="${r(plot.y + plot.h)}" stroke="${t.axis.color}" stroke-width="${r(lw)}"/>`);
      parts.push(`<line data-axis-line="x" x1="${r(plot.x)}" y1="${r(plot.y + plot.h)}" x2="${r(plot.x + plot.w)}" y2="${r(plot.y + plot.h)}" stroke="${t.axis.color}" stroke-width="${r(lw)}"/>`);
    }
    // Axis titles: the price title rotated on the outer edge, the date title under the dates.
    if (t.yAxis.title && t.axisSide !== "none") {
      const size = axisSize * 0.85;
      const cy = plot.y + plot.h / 2;
      const cx = t.axisSide === "right" ? W - pad.right - size * 0.75 : pad.left + size * 0.75;
      const text = t.axis.uppercase ? t.yAxis.title.toUpperCase() : t.yAxis.title;
      parts.push(`<text data-axis-title="y" x="${r(cx)}" y="${r(cy)}" transform="rotate(${t.axisSide === "right" ? 90 : -90} ${r(cx)} ${r(cy)})" text-anchor="middle" ${textAttrs(t.axis, size)}>${xml(text)}</text>`);
    }
    parts.push(...date.labels.map((label) => textLine(label.text, label.x, date.y, dateStyle, dateSize, label.anchor, ctx)));
    if (t.xAxis.title) {
      const size = dateSize * 0.85;
      const y = plot.y + plot.h + (t.xAxis.dates === "none" ? axisSize * 0.6 : Math.max(axisSize, dateSize) * 1.6) + size * 1.1;
      const text = dateStyle.uppercase ? t.xAxis.title.toUpperCase() : t.xAxis.title;
      parts.push(textLine(text, plot.x + plot.w / 2, y, dateStyle, size, "middle", ctx));
    }

    // Extended hours: shade pre-market and after-hours bars behind the series.
    const intraday = spec.data.interval === "hour" || spec.data.interval === "5min";
    if (intraday && spec.data.extended) {
      const half = bars.length > 1 ? Math.abs(layout.x(1) - layout.x(0)) / 2 : 0;
      for (const [from, to] of extendedRuns(bars, spec.data.interval)) {
        const x1 = Math.max(plot.x, layout.x(from) - half);
        const x2 = Math.min(plot.x + plot.w, layout.x(to) + half);
        parts.push(`<rect data-extended="1" x="${r(x1)}" y="${r(plot.y)}" width="${r(Math.max(1, x2 - x1))}" height="${r(plot.h)}" fill="${t.grid.color}" fill-opacity="0.55"/>`);
      }
    }

    // Highlighted date ranges sit behind the series.
    for (const overlay of spec.overlays) {
      if (overlay.type === "band") parts.push(`<g data-overlay-id="${xml(overlay.id)}" data-overlay-type="band">${band(overlay, bars, layout, k)}</g>`);
    }

    // Series. A typed price range can cut through the data, so clip it to the plot.
    const custom = !comparing && t.yAxis.min != null && t.yAxis.max != null && t.yAxis.max > t.yAxis.min;
    if (custom) {
      const lw = t.line.width * k;
      defs.push(`<clipPath id="${id("clip")}"><rect x="${r(plot.x - lw)}" y="${r(plot.y)}" width="${r(plot.w + lw * 2)}" height="${r(plot.h)}"/></clipPath>`);
    }
    const series: string[] = [];
    series.push(seriesSvg(spec, drawn, layout, k, stats, comparing, ctx));
    for (const line of lines) {
      const points = line.values.map((value, index) => (value == null ? null : ([layout.x(index), layout.y(value)] as [number, number])));
      const path = linePath(points, t.line.smooth);
      if (path) series.push(`<path data-compare="${xml(line.symbol)}" d="${path}" fill="none" stroke="${line.color}" stroke-width="${r(Math.max(0.5, t.line.width * k * 0.8))}" stroke-linejoin="round" stroke-linecap="round"/>`);
    }
    parts.push(custom ? `<g clip-path="url(#${id("clip")})">${series.join("")}</g>` : series.join(""));

    // Line labels (compare mode): each line's name at its right end, nudged apart; dragged ones stay put.
    if (comparing && spec.lineLabels) parts.push(lineLabelsSvg(spec, meta, stats, lines, drawn, layout, ctx));
  } else {
    parts.push(`<text x="${r(plot.x + plot.w / 2)}" y="${r(plot.y + plot.h / 2)}" text-anchor="middle" ${textAttrs(t.axis, axisSize * 1.4)}>No data to chart yet</text>`);
  }

  // Footer
  const footerSize = t.footer.size * k;
  if (footerLeft) parts.push(textLine(footerLeft, pad.left, H - pad.bottom, t.footer, fitSize(footerLeft, t.footer, footerSize, W * 0.62 - pad.left), null, ctx));
  if (footerRight) parts.push(textLine(footerRight, W - pad.right, H - pad.bottom, t.footer, fitSize(footerRight, t.footer, footerSize, W * 0.36 - pad.right), "end", ctx));

  // Overlays, in order (later ones on top). Bands were drawn behind the series.
  const point = (at: string) => {
    const index = barIndex(bars, at);
    if (index < 0) return null;
    const bar = bars[index] as ChartBar;
    const shown = drawn[index] ?? bar;
    return { x: layout.x(index), y: layout.y(shown.c) };
  };
  for (const overlay of spec.overlays) {
    if (overlay.type === "band") continue;
    const open = `<g data-overlay-id="${xml(overlay.id)}" data-overlay-type="${overlay.type}">`;
    if (overlay.type === "headline" || overlay.type === "text") parts.push(open + textBlock(overlay, show, k, W, H, ctx) + "</g>");
    else if (overlay.type === "callout") parts.push(open + callout(overlay, show, k, W, H, point, ctx) + "</g>");
    else if (overlay.type === "arrow") parts.push(open + arrow(overlay, k, W, H) + "</g>");
    else if (overlay.type === "dot") parts.push(open + dot(overlay, k, W, point, t.background, show, ctx) + "</g>");
    else if (overlay.type === "image") parts.push(open + image(overlay, W, H, input.imageHref) + "</g>");
  }

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${FONT_STACK}">` +
    (defs.length ? `<defs>${defs.join("")}</defs>` : "") +
    parts.join("") +
    `</svg>`;
  return { svg, stats, tokens, layout, compare: lines };
}

/** Date labels (auto, endpoints or none) and the x of each, for the vertical grid. */
function dateLabels(spec: ChartSpec, bars: readonly ChartBar[], layout: ChartLayout, style: TextStyle, size: number, W: number, padRight: number) {
  const t = spec.theme;
  const plot = layout.plot;
  const y = plot.y + plot.h + Math.max(t.axis.size * layout.k, size) * 1.35;
  const labels: Array<{ text: string; x: number; anchor: "start" | "middle" | "end" }> = [];
  const gridX: number[] = [];
  if (bars.length < 2) return { y, labels, gridX };
  const format = t.xAxis.format;
  const maxLabels = Math.max(2, Math.floor((plot.w / (size * 5.5)) * t.xAxis.density));
  const ticks = dateTicks(bars, maxLabels, format);
  for (const tick of ticks) gridX.push(layout.x(tick.index));
  if (t.xAxis.dates === "endpoints") {
    const cased = (s: string) => (style.uppercase ? s.toUpperCase() : s);
    labels.push({ text: cased(endpointLabel(bars, 0, format)), x: plot.x, anchor: "start" });
    labels.push({ text: cased(endpointLabel(bars, bars.length - 1, format)), x: plot.x + plot.w, anchor: "end" });
  } else if (t.xAxis.dates === "auto") {
    const items: Array<{ text: string; x: number; w: number }> = [];
    for (const tick of ticks) {
      const x = layout.x(tick.index);
      const text = style.uppercase ? tick.label.toUpperCase() : tick.label;
      const w = measureLine(text, style, size);
      if (x - w / 2 < plot.x - size * 0.5 || x + w / 2 > W - padRight) continue;
      items.push({ text, x, w });
    }
    // Too crowded (long formats, big fonts)? Keep every 2nd, 3rd… so the spacing stays even.
    const gap = size * 0.8;
    const collides = (list: typeof items) => list.some((item, i) => i > 0 && item.x - item.w / 2 < (list[i - 1] as (typeof items)[number]).x + (list[i - 1] as (typeof items)[number]).w / 2 + gap);
    let shown = items;
    for (let every = 2; collides(shown) && every <= items.length; every += 1) shown = items.filter((_item, i) => (items.length - 1 - i) % every === 0);
    for (const item of shown) labels.push({ text: item.text, x: item.x, anchor: "middle" });
    // Vertical grid lines only where a date is labeled.
    gridX.splice(0, gridX.length, ...shown.map((item) => item.x));
  }
  return { y, labels, gridX };
}

/** The main line's color: the theme's, or up/down when performance coloring is on for the whole move. */
export function lineColorFor(spec: ChartSpec, stats: SeriesStats | null): string {
  if (spec.perfColors === "overall" && stats) return stats.gainPct >= 0 ? spec.theme.candle.up : spec.theme.candle.down;
  return spec.theme.line.color;
}

/** A path through the non-null points; a gap (null) starts a new subpath. */
function linePath(points: ReadonlyArray<[number, number] | null>, smooth: boolean): string {
  let d = "";
  let run: Array<[number, number]> = [];
  const flush = () => {
    if (run.length) d += smooth ? smoothPath(run) : straightPath(run);
    run = [];
  };
  for (const point of points) {
    if (point) run.push(point);
    else flush();
  }
  flush();
  return d;
}

/** The main series: area/line (with performance coloring), candlesticks or OHLC bars. */
function seriesSvg(spec: ChartSpec, bars: readonly ChartBar[], layout: ChartLayout, k: number, stats: SeriesStats | null, comparing: boolean, ctx: Ctx): string {
  const t = spec.theme;
  const plot = layout.plot;
  const id = ctx.id;
  const out: string[] = [];
  const lineW = Math.max(0.5, t.line.width * k);
  const type = comparing && (spec.chartType === "candle" || spec.chartType === "ohlc") ? "line" : spec.chartType;
  if (type === "candle" || type === "ohlc") {
    const slot = plot.w / bars.length;
    const bodyW = Math.max(1, slot * 0.62);
    bars.forEach((bar, index) => {
      const x = layout.x(index);
      const color = bar.c >= bar.o ? t.candle.up : t.candle.down;
      if (type === "candle") {
        const yTop = layout.y(Math.max(bar.o, bar.c));
        const yBottom = layout.y(Math.min(bar.o, bar.c));
        out.push(`<line x1="${r(x)}" y1="${r(layout.y(bar.h))}" x2="${r(x)}" y2="${r(layout.y(bar.l))}" stroke="${color}" stroke-width="${r(Math.max(1, bodyW / 6))}"/>`);
        out.push(`<rect data-candle="${bar.c >= bar.o ? "up" : "down"}" x="${r(x - bodyW / 2)}" y="${r(yTop)}" width="${r(bodyW)}" height="${r(Math.max(1, yBottom - yTop))}" fill="${color}"/>`);
      } else {
        // OHLC: the high-low range, open tick to the left, close tick to the right.
        const stroke = Math.max(1, Math.min(lineW * 0.6, bodyW / 3));
        const tick = Math.max(stroke, bodyW / 2);
        out.push(
          `<path data-ohlc="${bar.c >= bar.o ? "up" : "down"}" d="M${r(x)} ${r(layout.y(bar.h))}V${r(layout.y(bar.l))}M${r(x - tick)} ${r(layout.y(bar.o))}H${r(x)}M${r(x)} ${r(layout.y(bar.c))}H${r(x + tick)}" fill="none" stroke="${color}" stroke-width="${r(stroke)}"/>`,
        );
      }
    });
    return out.join("");
  }
  const points = bars.map((bar, index) => [layout.x(index), layout.y(bar.c)] as [number, number]);
  const path = t.line.smooth ? smoothPath(points) : straightPath(points);
  const perf = comparing ? "off" : spec.perfColors;
  const color = perf === "overall" ? lineColorFor(spec, stats) : t.line.color;
  if (type === "area") {
    const top = perf === "overall" ? color : t.area.color;
    const bottom = perf === "overall" ? color : (t.area.color2 ?? t.area.color);
    ctx.defs.push(`<linearGradient id="${id("area")}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}" stop-opacity="${t.area.opacity}"/><stop offset="1" stop-color="${bottom}" stop-opacity="${t.area.opacity2}"/></linearGradient>`);
    out.push(`<path d="${path}L${r(layout.x(bars.length - 1))} ${r(plot.y + plot.h)}L${r(plot.x)} ${r(plot.y + plot.h)}Z" fill="url(#${id("area")})"/>`);
  }
  const dash = t.line.dashed ? ` stroke-dasharray="${r(lineW * 3)} ${r(lineW * 2)}"` : "";
  if (perf === "segments") {
    for (const [from, to, up] of directionRuns(bars.map((bar) => bar.c))) {
      out.push(`<path data-perf="${up ? "up" : "down"}" d="${straightPath(points.slice(from, to + 1))}" fill="none" stroke="${up ? t.candle.up : t.candle.down}" stroke-width="${r(lineW)}" stroke-linejoin="round" stroke-linecap="round"${dash}/>`);
    }
    return out.join("");
  }
  // A gradient line changes color left to right across the plot (the performance color wins over it).
  let stroke = color;
  if (perf !== "overall" && t.line.gradient && t.line.gradient.length >= 2) {
    const stops = [...t.line.gradient].sort((a, b) => a.offset - b.offset).map((stop) => `<stop offset="${r(stop.offset)}" stop-color="${stop.color}"/>`).join("");
    ctx.defs.push(`<linearGradient id="${id("line")}" gradientUnits="userSpaceOnUse" x1="${r(plot.x)}" y1="0" x2="${r(plot.x + plot.w)}" y2="0">${stops}</linearGradient>`);
    stroke = `url(#${id("line")})`;
  }
  if (t.line.glow) {
    ctx.defs.push(`<filter id="${id("lineglow")}" x="-5%" y="-20%" width="110%" height="140%"><feGaussianBlur stdDeviation="${r(lineW * 1.4)}"/></filter>`);
    out.push(`<path data-glow="1" d="${path}" fill="none" stroke="${stroke}" stroke-width="${r(lineW * 2.6)}" stroke-opacity="0.55" stroke-linejoin="round" filter="url(#${id("lineglow")})"/>`);
  }
  out.push(`<path d="${path}" fill="none" stroke="${stroke}" stroke-width="${r(lineW)}" stroke-linejoin="round" stroke-linecap="round"${dash}/>`);
  return out.join("");
}

/** Compare line labels at their right ends (or where the user dragged them). */
function lineLabelsSvg(spec: ChartSpec, meta: ChartMeta, stats: SeriesStats | null, lines: readonly CompareLineDrawn[], drawn: readonly ChartBar[], layout: ChartLayout, ctx: Ctx): string {
  const t = spec.theme;
  const plot = layout.plot;
  const W = spec.size.w;
  const H = spec.size.h;
  const style: TextStyle = { ...t.title, size: t.axis.size * 1.05, weight: Math.max(700, t.title.weight), uppercase: false, italic: false, glow: null };
  const size = style.size * layout.k;
  const lastValue = (values: ReadonlyArray<number | null>) => [...values].reverse().find((v): v is number => v != null);
  const items = [
    { key: "main", label: meta.name || meta.ticker, color: lineColorFor(spec, stats), y: layout.y((drawn[drawn.length - 1] as ChartBar).c) },
    ...lines.map((line, index) => ({ key: String(index), label: line.label, color: line.color, y: layout.y(lastValue(line.values) ?? 0) })),
  ].filter((item) => item.label);
  const out: string[] = [];
  const emit = (key: string, svg: string) => out.push(`<g data-overlay-id="label:${key}" data-overlay-type="label">${svg}</g>`);
  for (const item of items) {
    const placed = spec.lineLabelPos[item.key];
    if (!placed) continue;
    emit(item.key, textLine(item.label, placed.x * W, placed.y * H + size * 0.8, { ...style, color: item.color }, size, null, ctx));
  }
  let prev = -Infinity;
  for (const item of items.filter((i) => !spec.lineLabelPos[i.key]).sort((a, b) => a.y - b.y)) {
    let y = Math.max(item.y - size * 0.55, plot.y + size * 0.8, prev + size * 1.15);
    y = Math.min(y, plot.y + plot.h - size * 0.2);
    prev = y;
    emit(item.key, textLine(item.label, plot.x + plot.w, y, { ...style, color: item.color }, size, "end", ctx));
  }
  return out.join("");
}

/** Convenience: just the SVG. */
export function renderChartSvg(input: RenderInput): string {
  return renderChart(input).svg;
}

function band(overlay: BandOverlay, bars: readonly ChartBar[], layout: ChartLayout, k: number): string {
  const i0 = barIndex(bars, overlay.from);
  const i1 = barIndex(bars, overlay.to);
  if (i0 < 0 || i1 < 0) return "";
  const plot = layout.plot;
  const xa = layout.x(Math.min(i0, i1));
  const xb = layout.x(Math.max(i0, i1));
  let out = `<rect x="${r(xa)}" y="${r(plot.y)}" width="${r(Math.max(2, xb - xa))}" height="${r(plot.h)}" fill="${overlay.fill}" fill-opacity="${r(overlay.opacity)}"/>`;
  if (overlay.border) {
    const w = Math.max(2, 4 * k);
    for (const x of [xa, xb]) out += `<line x1="${r(x)}" y1="${r(plot.y)}" x2="${r(x)}" y2="${r(plot.y + plot.h)}" stroke="${overlay.border}" stroke-width="${r(w)}"/>`;
  }
  return out;
}

/** Rect with individually rounded corners (two-tier headline boxes). */
function roundRect(x: number, y: number, w: number, h: number, tl: number, tr: number, br: number, bl: number): string {
  const m = Math.min(w, h) / 2;
  [tl, tr, br, bl] = [tl, tr, br, bl].map((v) => Math.max(0, Math.min(v, m))) as [number, number, number, number];
  return (
    `M${r(x + tl)} ${r(y)}H${r(x + w - tr)}Q${r(x + w)} ${r(y)} ${r(x + w)} ${r(y + tr)}` +
    `V${r(y + h - br)}Q${r(x + w)} ${r(y + h)} ${r(x + w - br)} ${r(y + h)}` +
    `H${r(x + bl)}Q${r(x)} ${r(y + h)} ${r(x)} ${r(y + h - bl)}` +
    `V${r(y + tl)}Q${r(x)} ${r(y)} ${r(x + tl)} ${r(y)}Z`
  );
}

function textBlock(overlay: HeadlineOverlay | TextOverlay, show: (text: string) => string, k: number, W: number, H: number, ctx: Ctx): string {
  const headline = overlay.type === "headline" ? overlay : null;
  const b = block(show(overlay.text), overlay.style, k, headline?.lineHeight ?? 1.08);
  const x = overlay.x * W;
  const y = overlay.y * H;
  const box = headline?.box ?? null;
  const sub = headline?.sub && headline.sub.text.trim() ? headline.sub : null;
  const sb = sub ? block(show(sub.text), sub.style, k, 1.1) : null;
  if (!box && !sb) {
    return `<rect x="${r(x)}" y="${r(y)}" width="${r(b.width)}" height="${r(b.height)}" fill="#000" fill-opacity="0"/>` + blockText(b, x, y, overlay.align, ctx);
  }
  const padX = box ? box.padX * k : 0;
  const padY = box ? box.padY * k : 0;
  const innerW = Math.max(b.width, sb?.width ?? 0);
  const bw = innerW + padX * 2;
  let shadow = "";
  if (box?.shadow) {
    ctx.defs.push(`<filter id="${ctx.id(`sh-${overlay.id}`)}" x="-20%" y="-20%" width="140%" height="160%"><feDropShadow dx="0" dy="${r(8 * k)}" stdDeviation="${r(10 * k)}" flood-color="#000" flood-opacity="0.45"/></filter>`);
    shadow = ` filter="url(#${ctx.id(`sh-${overlay.id}`)})"`;
  }
  if (box && sub && sb && sub.fill) {
    // Two-tier: main box and sub box stacked, the same width.
    const subPadY = Math.max(padY * 0.55, sb.size * 0.28);
    const mh = b.height + padY * 2;
    const sh = sb.height + subPadY * 2;
    const R = box.radius * k;
    const above = sub.position === "above";
    const [mainY, subY] = above ? [y + sh, y] : [y, y + mh];
    return (
      `<path d="${roundRect(x, mainY, bw, mh, above ? 0 : R, above ? 0 : R, above ? R : 0, above ? R : 0)}" fill="${box.fill}"${shadow}/>` +
      `<path d="${roundRect(x, subY, bw, sh, above ? R : 0, above ? R : 0, above ? 0 : R, above ? 0 : R)}" fill="${sub.fill}"/>` +
      blockText(b, x + padX, mainY + padY, overlay.align, ctx, innerW) +
      blockText(sb, x + padX, subY + subPadY, overlay.align, ctx, innerW)
    );
  }
  // One box shared by both lines (or free text with a sub-line).
  const gap = sb ? sb.size * (box ? 0.25 : 0.3) : 0;
  const bh = b.height + (sb ? gap + sb.height : 0) + padY * 2;
  const above = sub?.position === "above";
  const mainTop = y + padY + (sb && above ? sb.height + gap : 0);
  let out = box
    ? `<rect x="${r(x)}" y="${r(y)}" width="${r(bw)}" height="${r(bh)}" rx="${r(box.radius * k)}" fill="${box.fill}"${shadow}/>`
    : `<rect x="${r(x)}" y="${r(y)}" width="${r(bw)}" height="${r(bh)}" fill="#000" fill-opacity="0"/>`;
  out += blockText(b, x + padX, mainTop, overlay.align, ctx, innerW);
  if (sb) out += blockText(sb, x + padX, above ? y + padY : mainTop + b.height + gap, overlay.align, ctx, innerW);
  return out;
}

/** Filled arrowhead or open chevron at (x, y) pointing along (ux, uy). */
function arrowHead(x: number, y: number, ux: number, uy: number, length: number, color: string, width: number, kind: "filled" | "open"): string {
  const half = length * 0.62;
  const bx = x - ux * length;
  const by = y - uy * length;
  const left = { x: bx - uy * half, y: by + ux * half };
  const right = { x: bx + uy * half, y: by - ux * half };
  return kind === "filled"
    ? `<path d="M${r(x)} ${r(y)}L${r(left.x)} ${r(left.y)}L${r(right.x)} ${r(right.y)}Z" fill="${color}" stroke="${color}" stroke-width="${r(width * 0.3)}" stroke-linejoin="round"/>`
    : `<path d="M${r(left.x)} ${r(left.y)}L${r(x)} ${r(y)}L${r(right.x)} ${r(right.y)}" fill="none" stroke="${color}" stroke-width="${r(width)}" stroke-linecap="round" stroke-linejoin="round"/>`;
}

function callout(
  overlay: CalloutOverlay,
  show: (text: string) => string,
  k: number,
  W: number,
  H: number,
  point: (at: string) => { x: number; y: number } | null,
  ctx: Ctx,
): string {
  const b = block(show(overlay.text), overlay.style, k);
  const plain = overlay.variant === "text";
  const padX = plain ? 0 : b.size * 0.55;
  const padY = plain ? 0 : b.size * 0.4;
  const box = { x: overlay.x * W, y: overlay.y * H, w: b.width + padX * 2, h: b.height + padY * 2 };
  let leader = "";
  const target = overlay.pointAt ? point(overlay.pointAt) : null;
  if (target) {
    const cx = Math.min(Math.max(target.x, box.x), box.x + box.w);
    // A box leaves from its top or bottom edge (as before); plain text from the side facing the bar.
    const cy = target.y < box.y ? box.y : !plain || target.y > box.y + box.h ? box.y + box.h + (plain ? b.size * 0.15 : 0) : box.y + box.h / 2;
    if (overlay.pointer === "arrow") {
      const width = Math.max(2, b.size / 9);
      const dx = target.x - cx;
      const dy = target.y - cy;
      const length = Math.hypot(dx, dy) || 1;
      const ux = dx / length;
      const uy = dy / length;
      const stop = b.size * 0.55;
      const ex = target.x - ux * stop;
      const ey = target.y - uy * stop;
      const head = width * 4;
      leader =
        `<line x1="${r(cx)}" y1="${r(cy)}" x2="${r(ex - ux * head * 0.6)}" y2="${r(ey - uy * head * 0.6)}" stroke="${overlay.lineColor}" stroke-width="${r(width)}" stroke-linecap="round"/>` +
        arrowHead(ex, ey, ux, uy, head, overlay.lineColor, width, "filled");
    } else {
      const width = Math.max(1, 3 * k);
      leader =
        `<line x1="${r(cx)}" y1="${r(cy)}" x2="${r(target.x)}" y2="${r(target.y)}" stroke="${overlay.lineColor}" stroke-width="${r(width)}"/>` +
        `<circle cx="${r(target.x)}" cy="${r(target.y)}" r="${r(width * 2.6)}" fill="${overlay.lineColor}"/>`;
    }
  }
  const rect = plain
    ? `<rect x="${r(box.x)}" y="${r(box.y)}" width="${r(box.w)}" height="${r(box.h)}" fill="#000" fill-opacity="0"/>`
    : `<rect x="${r(box.x)}" y="${r(box.y)}" width="${r(box.w)}" height="${r(box.h)}" rx="${r(overlay.radius * k)}" fill="${overlay.fill}"/>`;
  return leader + rect + blockText(b, box.x + padX, box.y + padY, "left", ctx);
}

/**
 * Quadratic curve (or straight line) with a head.
 * arc (PubCommand): the control point sits sideways from the middle; the shaft stops at the head's base.
 * hockey (the OxfordHub Chart Builder's arrow, kept for its templates): the control point is pulled toward the
 * corner under the tip (flat start, steep finish), the head is width × headSize long (at most 0.9 × the arrow), and a filled
 * head covers the last 70% of its length of shaft so the round cap never pokes through.
 */
export function arrowGeometry(
  overlay: Pick<ArrowOverlay, "x1" | "y1" | "x2" | "y2" | "bend" | "width"> & Partial<Pick<ArrowOverlay, "shape" | "head" | "headSize" | "curve">>,
  k: number,
  W: number,
  H: number,
) {
  const x1 = overlay.x1 * W;
  const y1 = overlay.y1 * H;
  const x2 = overlay.x2 * W;
  const y2 = overlay.y2 * H;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const length = Math.hypot(dx, dy) || 1;
  const hockey = overlay.curve === "hockey";
  const bend = overlay.shape === "straight" ? 0 : overlay.bend;
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  let cx: number;
  let cy: number;
  if (hockey) {
    const [kx, ky] = bend >= 0 ? [x2, y1] : [x1, y2];
    cx = mx + (kx - mx) * Math.abs(bend);
    cy = my + (ky - my) * Math.abs(bend);
  } else {
    cx = mx + (-dy / length) * bend * length * 0.35;
    cy = my + (dx / length) * bend * length * 0.35;
  }
  const width = Math.max(1, overlay.width * k);
  const size = width * (overlay.headSize ?? 3.2);
  // The hockey head is as long as the old app drew it, but never longer than the arrow (a short, thick arrow).
  const head = overlay.head === "none" ? 0 : Math.min(size, length * (hockey ? 0.9 : 0.6));
  const tx = x2 - cx;
  const ty = y2 - cy;
  const tl = Math.hypot(tx, ty) || 1;
  const ux = tx / tl;
  const uy = ty / tl;
  // An open head is a chevron the shaft runs into; a filled one hides the shaft's end.
  const back = overlay.head === "open" ? 0 : hockey ? (overlay.head === "filled" ? head * 0.7 : 0) : head;
  const base = { x: x2 - ux * back, y: y2 - uy * back };
  return { x1, y1, x2, y2, cx, cy, width, head, ux, uy, base, hockey };
}

function arrow(overlay: ArrowOverlay, k: number, W: number, H: number): string {
  const g = arrowGeometry(overlay, k, W, H);
  let ctrl: { x: number; y: number };
  let end: { x: number; y: number };
  if (g.hockey) {
    // The old app: the shaft keeps the original control point and ends inside the head.
    end = g.base;
    ctrl = overlay.shape === "straight" ? { x: (g.x1 + end.x) / 2, y: (g.y1 + end.y) / 2 } : { x: g.cx, y: g.cy };
  } else {
    // Pull the control point toward the base so the shaft meets the head smoothly.
    ctrl = { x: (g.cx + g.base.x) / 2, y: (g.cy + g.base.y) / 2 };
    end = { x: g.base.x + g.ux * (overlay.head === "filled" ? 1 : 0), y: g.base.y + g.uy * (overlay.head === "filled" ? 1 : 0) };
  }
  let shaft: string;
  if (overlay.taper) {
    // Hairline at the tail, full width at the head: a filled outline along the curve.
    const N = 48;
    const at = (s: number): [number, number] => [
      (1 - s) * (1 - s) * g.x1 + 2 * (1 - s) * s * ctrl.x + s * s * end.x,
      (1 - s) * (1 - s) * g.y1 + 2 * (1 - s) * s * ctrl.y + s * s * end.y,
    ];
    const left: string[] = [];
    const right: string[] = [];
    for (let i = 0; i <= N; i += 1) {
      const s = i / N;
      const [px, py] = at(s);
      const [qx, qy] = at(Math.min(1, s + 1 / N));
      const [rx, ry] = at(Math.max(0, s - 1 / N));
      const tl = Math.hypot(qx - rx, qy - ry) || 1;
      const tx = (qx - rx) / tl;
      const ty = (qy - ry) / tl;
      const hw = (g.width * (0.08 + 0.92 * Math.pow(s, 0.8))) / 2;
      left.push(`${r(px - ty * hw)} ${r(py + tx * hw)}`);
      right.push(`${r(px + ty * hw)} ${r(py - tx * hw)}`);
    }
    shaft = `<path d="M${left.join("L")}L${right.reverse().join("L")}Z" fill="${overlay.color}"/>`;
  } else {
    shaft = `<path d="M${r(g.x1)} ${r(g.y1)}Q${r(ctrl.x)} ${r(ctrl.y)} ${r(end.x)} ${r(end.y)}" fill="none" stroke="${overlay.color}" stroke-width="${r(g.width)}" stroke-linecap="round"/>`;
  }
  return shaft + (overlay.head === "none" ? "" : arrowHead(g.x2, g.y2, g.ux, g.uy, g.head, overlay.color, g.width, overlay.head));
}

function dot(overlay: DotOverlay, k: number, W: number, point: (at: string) => { x: number; y: number } | null, background: string, show: (text: string) => string, ctx: Ctx): string {
  const p = point(overlay.at);
  if (!p) return "";
  const radius = Math.max(1, overlay.radius * k);
  let out = overlay.ring ? `<circle cx="${r(p.x)}" cy="${r(p.y)}" r="${r(radius * 1.6)}" fill="${overlay.ring}"/>` : "";
  out += overlay.hollow
    ? `<circle cx="${r(p.x)}" cy="${r(p.y)}" r="${r(radius)}" fill="${overlay.fill ?? background}" stroke="${overlay.color}" stroke-width="${r(radius * 0.45)}"/>`
    : `<circle cx="${r(p.x)}" cy="${r(p.y)}" r="${r(radius)}" fill="${overlay.color}" stroke="${background}" stroke-width="${r(radius * 0.35)}"/>`;
  const label = show(overlay.label).trim();
  if (label) {
    const size = overlay.labelStyle.size * k;
    const text = overlay.labelStyle.uppercase ? label.toUpperCase() : label;
    const nearRight = p.x > W * 0.75;
    out += textLine(text, nearRight ? p.x - radius * 1.6 : p.x + radius * 1.6, p.y - radius * 1.6, overlay.labelStyle, size, nearRight ? "end" : "start", ctx);
  }
  return out;
}

function image(overlay: ImageOverlay, W: number, H: number, imageHref?: (assetId: string) => string | null): string {
  const href = imageHref?.(overlay.assetId);
  const width = overlay.w * W;
  const height = width / overlay.aspect;
  const x = overlay.x * W;
  const y = overlay.y * H;
  if (!href) return `<rect x="${r(x)}" y="${r(y)}" width="${r(width)}" height="${r(height)}" fill="#000" fill-opacity="0"/>`;
  return `<image href="${xml(href)}" x="${r(x)}" y="${r(y)}" width="${r(width)}" height="${r(height)}" opacity="${overlay.opacity}" preserveAspectRatio="xMidYMid meet"/>`;
}

export { fmtPrice };
