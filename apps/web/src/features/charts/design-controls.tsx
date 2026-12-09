"use client";

/**
 * The ChartBuilder's detailed design controls: every theme option (background, fonts, title band, line and
 * fill, grid, both axes, padding) and every annotation option (headline box and sub-line, callouts, arrows,
 * dots, highlight bands). Kept out of editor.tsx so the editor stays readable; all of it edits the same
 * ChartSpec the renderer draws.
 */
import { Input, Label, Textarea } from "@pubcommand/ui";
import { useId, useState, type ReactNode } from "react";
import { normalizeHex } from "../../../../../modules/pubsetup/fields";
import { FONT_FAMILIES, familyWeights, type FontFamily } from "../../../../../modules/charts/font-catalog";
import { barIndex } from "../../../../../modules/charts/render";
import {
  BG_KINDS,
  DATE_FORMATS,
  DEFAULT_SUB_STYLE,
  safeColor,
  type BandOverlay,
  type ChartSpec,
  type HeadlineOverlay,
  type Overlay,
  type TextStyle,
  type Theme,
} from "../../../../../modules/charts/spec";
import { isoDate, type ChartBar } from "../../../../../modules/charts/tokens";

type Update = (change: (draft: ChartSpec) => void) => void;

// ----------------------------------------------------------------------------- small fields

export function toHex(value: string): string {
  return /^#[0-9a-f]{6}$/i.test(value)
    ? value
    : /^#[0-9a-f]{8}$/i.test(value)
      ? value.slice(0, 7)
      : /^#[0-9a-f]{3}$/i.test(value)
        ? `#${[...value.slice(1)].map((c) => c + c).join("")}`
        : "#ffffff";
}

/** A color swatch plus a text box for hex or rgba() (for transparency). Only safe colors are accepted. */
export function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [bad, setBad] = useState(false);
  const errorId = useId();
  return (
    <div className="min-w-0">
      <div className="flex min-h-11 min-w-0 items-center gap-2">
        <input
          type="color"
          aria-label={label}
          value={toHex(value)}
          onChange={(event) => {
            setDraft(null);
            setBad(false);
            onChange(event.target.value);
          }}
          className="h-9 w-11 shrink-0 rounded border border-line bg-white p-0.5"
        />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold">{label}</span>
          <input
            aria-label={`${label} (hex or rgba)`}
            aria-invalid={bad}
            aria-describedby={bad ? errorId : undefined}
            className={`w-full min-w-0 rounded border bg-white px-1.5 py-0.5 font-mono text-xs ${bad ? "border-[#b42318]" : "border-line"}`}
            value={draft ?? value}
            onChange={(event) => {
              setDraft(event.target.value);
              setBad(false);
            }}
            onBlur={() => {
              if (draft != null && draft.trim() !== "") {
                // A hex code may be typed with or without # and in 3 or 6 digits; it is saved as #rrggbb.
                const clean = normalizeHex(draft) ?? safeColor(draft, "");
                if (!clean) {
                  setBad(true);
                  return;
                }
                onChange(clean);
              }
              setBad(false);
              setDraft(null);
            }}
          />
        </span>
      </div>
      {bad ? (
        <p id={errorId} role="alert" className="mt-1 text-xs font-medium text-[#b42318]">
          Not a color. Type a hex code (3 or 6 digits, like #1D4ED8) or rgba(…).
        </p>
      ) : null}
    </div>
  );
}

/** A color that can be switched off (null). */
export function OptionalColor({ label, value, fallback, onChange }: { label: string; value: string | null; fallback: string; onChange: (value: string | null) => void }) {
  return (
    <div className="min-w-0">
      <Check label={label} checked={value != null} onChange={(on) => onChange(on ? fallback : null)} />
      {value != null ? <ColorField label="Color" value={value} onChange={onChange} /> : null}
    </div>
  );
}

export function Check({ label, checked, onChange, title }: { label: string; checked: boolean; onChange: (value: boolean) => void; title?: string }) {
  return (
    <label className="flex min-h-9 items-center gap-2 text-sm" title={title}>
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      {label}
    </label>
  );
}

export function Range({
  label,
  value,
  min,
  max,
  step = 1,
  onChange,
  format,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
  format?: (value: number) => string;
}) {
  return (
    <label className="block min-w-0 text-sm">
      <span className="flex justify-between gap-2">
        <span>{label}</span>
        <span className="font-mono text-xs text-muted">{format ? format(value) : Math.round(value * 100) / 100}</span>
      </span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(event) => onChange(Number(event.target.value))} className="w-full" />
    </label>
  );
}

export function Select<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: ReadonlyArray<readonly [T, string]>;
  onChange: (value: T) => void;
}) {
  return (
    <label className="block min-w-0 text-sm">
      {label}
      <select className="pc-control w-full" value={value} onChange={(event) => onChange(event.target.value as T)}>
        {options.map(([option, text]) => (
          <option key={option} value={option}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}

/**
 * A number box that commits when you leave it (or press Enter), so typing "1500" is not clamped at "1".
 * An empty or invalid entry keeps the last value.
 */
export function NumberField({
  label,
  value,
  onChange,
  min,
  max,
  step,
  placeholder,
}: {
  label: string;
  value: number | null;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  placeholder?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft == null) return;
    const n = Number(draft.trim());
    if (draft.trim() !== "" && Number.isFinite(n)) onChange(Math.min(max ?? Infinity, Math.max(min ?? -Infinity, n)));
    setDraft(null);
  };
  return (
    <label className="block min-w-0 text-sm">
      {label}
      <Input
        type="number"
        inputMode="decimal"
        value={draft ?? value ?? ""}
        min={min}
        max={max}
        step={step ?? "any"}
        placeholder={placeholder}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") commit();
        }}
      />
    </label>
  );
}

/** A collapsible group of controls. */
export function Section({ title, children, open = false }: { title: string; children: ReactNode; open?: boolean }) {
  return (
    <details className="group rounded-md border border-line" open={open || undefined}>
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between px-3 text-sm font-semibold text-ink">
        {title}
        <span className="text-xs text-muted group-open:rotate-180" aria-hidden>
          ▾
        </span>
      </summary>
      <div className="space-y-3 border-t border-line p-3">{children}</div>
    </details>
  );
}

const grid2 = "grid grid-cols-2 gap-2";

// ----------------------------------------------------------------------------- text style

/** Font, weight, size, color, capitals, italic and glow for any text. */
export function TextStyleControls({
  style,
  onChange,
  minSize = 8,
  maxSize = 240,
}: {
  style: TextStyle;
  onChange: (change: (style: TextStyle) => void) => void;
  minSize?: number;
  maxSize?: number;
}) {
  const font = style.font ?? "Inter";
  const weights = familyWeights(font);
  return (
    <div className="space-y-2">
      <div className={grid2}>
        <Select<FontFamily>
          label="Font"
          value={font}
          options={FONT_FAMILIES.map((family) => [family, family] as const)}
          onChange={(family) =>
            onChange((s) => {
              s.font = family;
              const ws = familyWeights(family);
              s.weight = ws.reduce((best, w) => (Math.abs(w - s.weight) <= Math.abs(best - s.weight) ? w : best));
            })
          }
        />
        <Select
          label="Weight"
          value={String(weights.includes(style.weight) ? style.weight : weights[0])}
          options={weights.map((w) => [String(w), String(w)] as const)}
          onChange={(w) => onChange((s) => void (s.weight = Number(w)))}
        />
      </div>
      <Range label="Size" value={style.size} min={minSize} max={Math.max(maxSize, style.size)} onChange={(size) => onChange((s) => void (s.size = size))} />
      <ColorField label="Color" value={style.color} onChange={(color) => onChange((s) => void (s.color = color))} />
      <div className="flex flex-wrap gap-x-4">
        <Check label="Capitals" checked={style.uppercase} onChange={(on) => onChange((s) => void (s.uppercase = on))} />
        <Check label="Italic" checked={Boolean(style.italic)} onChange={(on) => onChange((s) => void (s.italic = on))} />
        <Check label="Glow" checked={Boolean(style.glow)} onChange={(on) => onChange((s) => void (s.glow = on ? s.color : null))} />
      </div>
      {style.glow ? <ColorField label="Glow color" value={style.glow} onChange={(color) => onChange((s) => void (s.glow = color))} /> : null}
    </div>
  );
}

// ----------------------------------------------------------------------------- theme sections

/** Every theme option, in collapsible groups under the Design panel. */
export function DesignSections({ spec, update }: { spec: ChartSpec; update: Update }) {
  const t = spec.theme;
  const theme = (change: (theme: Theme) => void) => update((draft) => change(draft.theme));
  const style = (key: "title" | "subtitle" | "footer" | "axis") => (change: (s: TextStyle) => void) => theme((th) => change(th[key]));
  const y = t.yAxis;
  const customRange = y.min != null || y.max != null;
  const rangeError = customRange && (y.min == null || y.max == null || y.max <= y.min);
  return (
    <div className="mt-3 space-y-2">
      <Section title="Background & spacing">
        <Select
          label="Background"
          value={t.bgKind}
          options={BG_KINDS.map(
            (kind) =>
              [
                kind,
                {
                  solid: "Solid",
                  linear: "Fade down",
                  radial: "Glow from the center",
                  diagonal: "Diagonal",
                }[kind],
              ] as const,
          )}
          onChange={(kind) => theme((th) => void ((th.bgKind = kind), kind !== "solid" && !th.background2 && (th.background2 = th.background)))}
        />
        <div className={grid2}>
          <ColorField label="Color" value={t.background} onChange={(color) => theme((th) => void (th.background = color))} />
          {t.bgKind !== "solid" ? <ColorField label="Color 2" value={t.background2 ?? t.background} onChange={(color) => theme((th) => void (th.background2 = color))} /> : null}
        </div>
        <div className={grid2}>
          <Select
            label="Texture"
            value={t.pattern}
            options={
              [
                ["none", "None"],
                ["dots", "Dots"],
                ["grid", "Fine grid"],
              ] as const
            }
            onChange={(pattern) => theme((th) => void (th.pattern = pattern))}
          />
          {t.pattern !== "none" ? <ColorField label="Texture color" value={t.patternColor} onChange={(color) => theme((th) => void (th.patternColor = color))} /> : null}
        </div>
        <OptionalColor label="Border around the chart" value={t.border} fallback="#ffffff" onChange={(color) => theme((th) => void (th.border = color))} />
        <Check
          label="Padding: the same on all sides"
          checked={!t.paddingSides}
          onChange={(same) =>
            theme(
              (th) =>
                void (th.paddingSides = same
                  ? null
                  : {
                      top: th.padding,
                      right: th.padding,
                      bottom: th.padding,
                      left: th.padding,
                    }),
            )
          }
        />
        {t.paddingSides ? (
          <div className={grid2}>
            {(["top", "right", "bottom", "left"] as const).map((side) => (
              <Range
                key={side}
                label={side[0]!.toUpperCase() + side.slice(1)}
                value={t.paddingSides![side]}
                min={0}
                max={0.3}
                step={0.005}
                onChange={(v) => theme((th) => void (th.paddingSides && (th.paddingSides[side] = v)))}
              />
            ))}
          </div>
        ) : (
          <Range label="Padding" value={t.padding} min={0} max={0.2} step={0.005} onChange={(v) => theme((th) => void (th.padding = v))} />
        )}
      </Section>

      <Section title="Title, subtitle & footer">
        <div className={grid2}>
          <OptionalColor label="Title band" value={t.header.fill} fallback="#1d4ed8" onChange={(color) => theme((th) => void (th.header.fill = color))} />
          <OptionalColor label="Title accent bar" value={t.titleAccent} fallback="#1d4ed8" onChange={(color) => theme((th) => void (th.titleAccent = color))} />
        </div>
        <Check label="Center the title" checked={t.header.align === "center"} onChange={(on) => theme((th) => void (th.header.align = on ? "center" : "left"))} />
        <p className="text-xs font-semibold uppercase tracking-wider text-muted">Title</p>
        <TextStyleControls style={t.title} onChange={style("title")} />
        <p className="text-xs font-semibold uppercase tracking-wider text-muted">Subtitle</p>
        <TextStyleControls style={t.subtitle} onChange={style("subtitle")} />
        <p className="text-xs font-semibold uppercase tracking-wider text-muted">Footer (source and brand)</p>
        <TextStyleControls style={t.footer} onChange={style("footer")} maxSize={80} />
      </Section>

      <Section title="Line & fill">
        <div className={grid2}>
          <ColorField label="Line" value={t.line.color} onChange={(color) => theme((th) => void (th.line.color = color))} />
          <Range label="Thickness" value={t.line.width} min={1} max={30} step={0.5} onChange={(v) => theme((th) => void (th.line.width = v))} />
        </div>
        <div className="flex flex-wrap gap-x-4">
          <Check label="Smooth" checked={t.line.smooth} onChange={(on) => theme((th) => void (th.line.smooth = on))} />
          <Check label="Dashed" checked={t.line.dashed} onChange={(on) => theme((th) => void (th.line.dashed = on))} />
          <Check label="Glow" checked={t.line.glow} onChange={(on) => theme((th) => void (th.line.glow = on))} />
          <Check
            label="Gradient"
            title="Color that changes along the line, left to right"
            checked={Boolean(t.line.gradient)}
            onChange={(on) =>
              theme(
                (th) =>
                  void (th.line.gradient = on
                    ? [
                        { offset: 0, color: th.line.color },
                        { offset: 1, color: "#a855f7" },
                      ]
                    : null),
              )
            }
          />
        </div>
        {t.line.gradient ? (
          <div className="space-y-2 rounded-md bg-canvas p-2">
            {t.line.gradient.map((stop, index) => (
              <div key={index} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-2">
                <ColorField
                  label={`Stop ${index + 1}`}
                  value={stop.color}
                  onChange={(color) => theme((th) => void (th.line.gradient && th.line.gradient[index] && (th.line.gradient[index].color = color)))}
                />
                <Range
                  label="Where"
                  value={stop.offset}
                  min={0}
                  max={1}
                  step={0.01}
                  format={(v) => `${Math.round(v * 100)}%`}
                  onChange={(v) => theme((th) => void (th.line.gradient && th.line.gradient[index] && (th.line.gradient[index].offset = v)))}
                />
                {t.line.gradient!.length > 2 ? (
                  <button
                    type="button"
                    className="min-h-9 text-xs font-semibold text-[#b42318]"
                    onClick={() => theme((th) => void (th.line.gradient = th.line.gradient?.filter((_s, i) => i !== index) ?? null))}
                  >
                    Remove
                  </button>
                ) : (
                  <span />
                )}
              </div>
            ))}
            {t.line.gradient.length < 5 ? (
              <button
                type="button"
                className="min-h-9 text-sm font-semibold text-accent"
                onClick={() =>
                  theme(
                    (th) =>
                      void th.line.gradient?.push({
                        offset: 1,
                        color: "#22d3ee",
                      }),
                  )
                }
              >
                + Add a color
              </button>
            ) : null}
          </div>
        ) : null}
        {spec.chartType === "area" ? (
          <>
            <p className="text-xs font-semibold uppercase tracking-wider text-muted">Fill under the line</p>
            <div className={grid2}>
              <ColorField label="Top" value={t.area.color} onChange={(color) => theme((th) => void (th.area.color = color))} />
              <Range label="Top opacity" value={t.area.opacity} min={0} max={1} step={0.05} onChange={(v) => theme((th) => void (th.area.opacity = v))} />
              <ColorField label="Bottom" value={t.area.color2 ?? t.area.color} onChange={(color) => theme((th) => void (th.area.color2 = color))} />
              <Range label="Bottom opacity" value={t.area.opacity2} min={0} max={1} step={0.05} onChange={(v) => theme((th) => void (th.area.opacity2 = v))} />
            </div>
          </>
        ) : null}
        <Check
          label="Plot card (a panel behind the chart)"
          checked={Boolean(t.plot)}
          onChange={(on) =>
            theme(
              (th) =>
                void (th.plot = on
                  ? {
                      fill: "#ffffff",
                      radius: 24,
                      border: null,
                      borderWidth: 2,
                    }
                  : null),
            )
          }
        />
        {t.plot ? (
          <div className="space-y-2 rounded-md bg-canvas p-2">
            <OptionalColor label="Card fill" value={t.plot.fill} fallback="#ffffff" onChange={(color) => theme((th) => void (th.plot && (th.plot.fill = color)))} />
            <OptionalColor label="Card border" value={t.plot.border} fallback="#e1e4ea" onChange={(color) => theme((th) => void (th.plot && (th.plot.border = color)))} />
            <div className={grid2}>
              <Range label="Corners" value={t.plot.radius} min={0} max={120} onChange={(v) => theme((th) => void (th.plot && (th.plot.radius = v)))} />
              {t.plot.border ? (
                <Range label="Border width" value={t.plot.borderWidth} min={0} max={12} step={0.5} onChange={(v) => theme((th) => void (th.plot && (th.plot.borderWidth = v)))} />
              ) : null}
            </div>
          </div>
        ) : null}
      </Section>

      <Section title="Grid">
        <div className="flex flex-wrap gap-x-4">
          <Check label="Horizontal lines" checked={t.grid.show} onChange={(on) => theme((th) => void (th.grid.show = on))} />
          <Check label="Vertical lines" checked={t.grid.vertical} onChange={(on) => theme((th) => void (th.grid.vertical = on))} />
          <Check label="Frame" checked={t.grid.frame} onChange={(on) => theme((th) => void (th.grid.frame = on))} />
          <Check label="Dashed" checked={t.grid.dashed} onChange={(on) => theme((th) => void (th.grid.dashed = on))} />
        </div>
        <div className={grid2}>
          <ColorField label="Color" value={t.grid.color} onChange={(color) => theme((th) => void (th.grid.color = color))} />
          <Range label="Thickness" value={t.grid.width} min={0.5} max={10} step={0.5} onChange={(v) => theme((th) => void (th.grid.width = v))} />
        </div>
      </Section>

      <Section title="Y axis · prices">
        <div className={grid2}>
          <Select
            label="Side"
            value={t.axisSide}
            options={
              [
                ["right", "Right"],
                ["left", "Left"],
                ["none", "Hidden"],
              ] as const
            }
            onChange={(side) => theme((th) => void (th.axisSide = side))}
          />
          <Select
            label="Decimals"
            value={String(y.decimals)}
            options={
              [
                ["-1", "Automatic"],
                ["0", "0"],
                ["1", "1"],
                ["2", "2"],
                ["3", "3"],
                ["4", "4"],
              ] as const
            }
            onChange={(v) => theme((th) => void (th.yAxis.decimals = Number(v)))}
          />
          <label className="block text-sm">
            Before
            <Input
              value={y.prefix ?? ""}
              maxLength={4}
              placeholder="auto ($)"
              title="Before the number, e.g. $"
              onChange={(event) => theme((th) => void (th.yAxis.prefix = event.target.value === "" ? null : event.target.value))}
            />
          </label>
          <label className="block text-sm">
            After
            <Input
              value={y.suffix}
              maxLength={4}
              placeholder="e.g. %"
              title="After the number, e.g. %"
              onChange={(event) => theme((th) => void (th.yAxis.suffix = event.target.value))}
            />
          </label>
        </div>
        <Range label="How many labels" value={y.ticks} min={2} max={12} onChange={(v) => theme((th) => void (th.yAxis.ticks = v))} />
        <Select
          label="Range"
          value={customRange ? "custom" : t.startAtZero ? "zero" : y.fit === "tight" ? "tight" : "fit"}
          options={
            [
              ["fit", "Fit the data (round numbers)"],
            ["tight", "Fit the data (tight)"],
              ["zero", "Start at 0"],
              ["custom", "Custom (min → max)"],
            ] as const
          }
          onChange={(mode) =>
            theme((th) => {
              th.startAtZero = mode === "zero";
              th.yAxis.fit = mode === "tight" ? "tight" : "nice";
              if (mode === "custom") {
                th.yAxis.min = th.yAxis.min ?? 0;
                th.yAxis.max = th.yAxis.max ?? 100;
              } else {
                th.yAxis.min = null;
                th.yAxis.max = null;
              }
            })
          }
        />
        {customRange ? (
          <div className={grid2}>
            <NumberField label="Min" value={y.min} onChange={(v) => theme((th) => void (th.yAxis.min = v))} />
            <NumberField label="Max" value={y.max} onChange={(v) => theme((th) => void (th.yAxis.max = v))} />
            {rangeError ? <p className="col-span-2 text-xs text-[#b42318]">Max must be above min.</p> : null}
          </div>
        ) : null}
        <Check label="Axis line beside the labels and along the bottom" checked={y.line} onChange={(on) => theme((th) => void (th.yAxis.line = on))} />
        <label className="block text-sm">
          Axis title
          <Input value={y.title} maxLength={80} placeholder="e.g. Share price" onChange={(event) => theme((th) => void (th.yAxis.title = event.target.value))} />
        </label>
        <Check
          label="Growth of $N (plot what an investment would be worth)"
          checked={y.growth != null}
          onChange={(on) => theme((th) => void (th.yAxis.growth = on ? 10_000 : null))}
        />
        {y.growth != null ? (
          <NumberField label="Starting investment ($)" value={y.growth} min={1} onChange={(v) => theme((th) => void (th.yAxis.growth = v))} />
        ) : null}
        <p className="text-xs font-semibold uppercase tracking-wider text-muted">Price labels</p>
        <TextStyleControls style={t.axis} onChange={style("axis")} maxSize={80} />
      </Section>

      <Section title="X axis · dates">
        <div className={grid2}>
          <Select
            label="Labels"
            value={t.xAxis.dates}
            options={
              [
                ["auto", "Spaced"],
                ["endpoints", "First and last"],
                ["none", "Hidden"],
              ] as const
            }
            onChange={(dates) => theme((th) => void (th.xAxis.dates = dates))}
          />
          <Select
            label="Format"
            value={t.xAxis.format}
            options={DATE_FORMATS.map(
              (f) =>
                [
                  f,
                  {
                    auto: "2024 · Jan '24",
                    short: "'24 · Jan",
                    long: "2024 · January 2024",
                    day: "Day numbers",
                  }[f],
                ] as const,
            )}
            onChange={(format) => theme((th) => void (th.xAxis.format = format))}
          />
        </div>
        <Range
          label="How many"
          value={t.xAxis.density}
          min={0.3}
          max={3}
          step={0.1}
          format={(v) => `${Math.round(v * 100)}%`}
          onChange={(v) => theme((th) => void (th.xAxis.density = v))}
        />
        <label className="block text-sm">
          Axis title
          <Input value={t.xAxis.title} maxLength={80} placeholder="e.g. Year" onChange={(event) => theme((th) => void (th.xAxis.title = event.target.value))} />
        </label>
        <Check
          label="Own style for the date labels"
          checked={Boolean(t.xAxis.style)}
          onChange={(on) => theme((th) => void (th.xAxis.style = on ? structuredClone(th.axis) : null))}
        />
        {t.xAxis.style ? <TextStyleControls style={t.xAxis.style} onChange={(change) => theme((th) => void (th.xAxis.style && change(th.xAxis.style)))} maxSize={80} /> : null}
      </Section>

      <Section title="Numbers">
        <Select
          label="Decimals in % figures ({gain}, {cagr})"
          value={String(spec.pctDecimals)}
          options={
            [
              ["0", "Whole numbers"],
              ["1", "1 decimal"],
              ["2", "2 decimals"],
            ] as const
          }
          onChange={(v) => update((draft) => void (draft.pctDecimals = Number(v)))}
        />
        <Check label='On a loss, "{gain} gain" reads "12% loss"' checked={spec.lossWord} onChange={(on) => update((draft) => void (draft.lossWord = on))} />
      </Section>
    </div>
  );
}

// ----------------------------------------------------------------------------- bar pickers

const KEYWORDS = ["start", "end", "high", "low"] as const;

/** Pick a bar: first, last, high, low, N bars from the end, or a date. */
function BarPicker({
  label,
  value,
  bars,
  onChange,
  allowExtremes = true,
}: {
  label: string;
  value: string;
  bars: readonly ChartBar[];
  onChange: (value: string) => void;
  allowExtremes?: boolean;
}) {
  // "end-N" and "start+N" both count bars; the picker shows them as bars before the end.
  const relEnd = /^end-(\d+)$/.exec(value);
  const relStart = /^start\+(\d+)$/.exec(value);
  const back = relEnd ? Number(relEnd[1]) : relStart ? Math.max(0, bars.length - 1 - Number(relStart[1])) : null;
  const keywords: readonly string[] = allowExtremes ? KEYWORDS : ["start", "end"];
  const mode = keywords.includes(value) ? value : back != null ? "rel" : "date";
  const dateOf = () => {
    const index = barIndex(bars, value);
    return index >= 0 && bars[index] ? isoDate(bars[index].t) : isoDate(Date.now());
  };
  return (
    <div className="min-w-0 space-y-1">
      <Select
        label={label}
        value={mode}
        options={[
          ["start", "First bar"],
          ["end", "Last bar"],
          ...(allowExtremes
            ? ([
                ["high", "High"],
                ["low", "Low"],
              ] as const)
            : []),
          ["rel", "Bars from the end"],
          ["date", "A date"],
        ]}
        onChange={(next) => onChange(next === "rel" ? "end-10" : next === "date" ? dateOf() : next)}
      />
      {mode === "rel" ? (
        <NumberField label="How many bars before the end" value={back ?? 10} min={0} max={Math.min(99_999, Math.max(0, bars.length - 1))} step={1} onChange={(v) => onChange(`end-${Math.round(v)}`)} />
      ) : null}
      {mode === "date" ? (
        <Input
          type="date"
          aria-label={`${label} date`}
          value={/^\d{4}-\d{2}-\d{2}$/.test(value) ? value : dateOf()}
          onChange={(event) => event.target.value && onChange(event.target.value)}
        />
      ) : null}
    </div>
  );
}

// ----------------------------------------------------------------------------- overlays

type OverlayChange = (change: (overlay: Overlay) => void) => void;

/** Headline text style, box, sub-line, alignment and color by performance. */
/** The chart's Up / Down colors (theme.candle), shown under a "Color by performance" switch so they can be set right there. */
export type UpDownColors = { up: string; down: string; onChange: (which: "up" | "down", color: string) => void };

export function PerfColorFields({ on, upDown }: { on: boolean; upDown?: UpDownColors }) {
  if (!on || !upDown) return null;
  return (
    <div className="rounded-md bg-canvas p-2">
      <div className={grid2}>
        <ColorField label="Up color (gain)" value={upDown.up} onChange={(color) => upDown.onChange("up", color)} />
        <ColorField label="Down color (loss)" value={upDown.down} onChange={(color) => upDown.onChange("down", color)} />
      </div>
      <p className="mt-1 text-xs text-muted">Shared by the whole chart: the line, boxes, arrows and dots that follow the move.</p>
    </div>
  );
}

export function HeadlineControls({ overlay, onChange, upDown }: { overlay: HeadlineOverlay; onChange: OverlayChange; upDown?: UpDownColors }) {
  const set = (change: (o: HeadlineOverlay) => void) => onChange((o) => void (o.type === "headline" && change(o)));
  return (
    <div className="space-y-2">
      <TextStyleControls style={overlay.style} onChange={(change) => set((o) => change(o.style))} />
      <div className={grid2}>
        <Select
          label="Align"
          value={overlay.align}
          options={
            [
              ["left", "Left"],
              ["center", "Center"],
              ["right", "Right"],
            ] as const
          }
          onChange={(align) => set((o) => void (o.align = align))}
        />
        <Range label="Line spacing" value={overlay.lineHeight} min={0.6} max={2} step={0.02} onChange={(v) => set((o) => void (o.lineHeight = v))} />
      </div>
      <Check
        label="Box behind the headline"
        checked={Boolean(overlay.box)}
        onChange={(on) =>
          set(
            (o) =>
              void (o.box = on
                ? {
                    fill: "#facc15",
                    radius: 18,
                    padX: 40,
                    padY: 26,
                    shadow: false,
                  }
                : null),
          )
        }
      />
      {overlay.box ? (
        <div className="space-y-2 rounded-md bg-canvas p-2">
          <ColorField label="Box color" value={overlay.box.fill} onChange={(color) => set((o) => void (o.box && (o.box.fill = color)))} />
          <div className={grid2}>
            <Range label="Corners" value={overlay.box.radius} min={0} max={200} onChange={(v) => set((o) => void (o.box && (o.box.radius = v)))} />
            <Range label="Padding across" value={overlay.box.padX} min={0} max={200} onChange={(v) => set((o) => void (o.box && (o.box.padX = v)))} />
            <Range label="Padding up/down" value={overlay.box.padY} min={0} max={200} onChange={(v) => set((o) => void (o.box && (o.box.padY = v)))} />
            <Check label="Shadow" checked={overlay.box.shadow} onChange={(on) => set((o) => void (o.box && (o.box.shadow = on)))} />
          </div>
        </div>
      ) : null}
      <Check label="Color by performance (Up / Down colors)" checked={overlay.perfColor} onChange={(on) => set((o) => void (o.perfColor = on))} />
      <PerfColorFields on={overlay.perfColor} upDown={upDown} />
      <Check
        label="Sub-line (a second, smaller line)"
        checked={Boolean(overlay.sub)}
        onChange={(on) =>
          set(
            (o) =>
              void (o.sub = on
                ? {
                    text: "IN {span}",
                    style: {
                      ...DEFAULT_SUB_STYLE,
                      color: o.style.color,
                      font: o.style.font,
                    },
                    fill: null,
                    position: "below",
                  }
                : null),
          )
        }
      />
      {overlay.sub ? (
        <div className="space-y-2 rounded-md bg-canvas p-2">
          <Input
            aria-label="Sub-line text"
            value={overlay.sub.text}
            maxLength={200}
            title="e.g. in 4 days / $1,000 into {grow:1000}"
            onChange={(event) => set((o) => void (o.sub && (o.sub.text = event.target.value)))}
          />
          <div className={grid2}>
            <Select
              label="Position"
              value={overlay.sub.position}
              options={
                [
                  ["below", "Below"],
                  ["above", "Above"],
                ] as const
              }
              onChange={(position) => set((o) => void (o.sub && (o.sub.position = position)))}
            />
          </div>
          {overlay.box ? (
            <OptionalColor label="Its own box (two-tier)" value={overlay.sub.fill} fallback="#0b1220" onChange={(color) => set((o) => void (o.sub && (o.sub.fill = color)))} />
          ) : null}
          <TextStyleControls style={overlay.sub.style} onChange={(change) => set((o) => void (o.sub && change(o.sub.style)))} />
        </div>
      ) : null}
    </div>
  );
}

/** Controls for the selected annotation. */
export function Inspector({ overlay, bars, onChange, upDown }: { overlay: Overlay; bars: readonly ChartBar[]; onChange: OverlayChange; upDown?: UpDownColors }) {
  const set = <K extends string>(key: K, value: unknown) => onChange((o) => void ((o as unknown as Record<string, unknown>)[key] = value));
  return (
    <div className="mt-3 space-y-2 rounded-md border border-line bg-canvas p-3">
      <p className="text-xs font-semibold uppercase tracking-wider text-muted">Selected {overlay.type === "band" ? "highlight" : overlay.type}</p>
      {"text" in overlay ? <Textarea aria-label="Text" rows={2} value={overlay.text} onChange={(event) => set("text", event.target.value)} /> : null}

      {overlay.type === "headline" ? <HeadlineControls overlay={overlay} onChange={onChange} upDown={upDown} /> : null}

      {overlay.type === "text" ? (
        <>
          <TextStyleControls style={overlay.style} onChange={(change) => onChange((o) => void (o.type === "text" && change(o.style)))} />
          <Select
            label="Align"
            value={overlay.align}
            options={
              [
                ["left", "Left"],
                ["center", "Center"],
                ["right", "Right"],
              ] as const
            }
            onChange={(align) => set("align", align)}
          />
        </>
      ) : null}

      {overlay.type === "callout" ? (
        <>
          <div className={grid2}>
            <Select
              label="Style"
              value={overlay.variant}
              options={
                [
                  ["box", "Text in a box"],
                  ["text", "Plain text"],
                ] as const
              }
              onChange={(variant) => set("variant", variant)}
            />
            {overlay.variant === "box" ? <ColorField label="Box" value={overlay.fill} onChange={(color) => set("fill", color)} /> : null}
          </div>
          {overlay.variant === "box" ? <Range label="Corners" value={overlay.radius} min={0} max={100} onChange={(v) => set("radius", v)} /> : null}
          <Check label="Point at a bar" checked={overlay.pointAt != null} onChange={(on) => set("pointAt", on ? "start" : null)} />
          {overlay.pointAt != null ? (
            <div className={grid2}>
              <BarPicker label="Points to" value={overlay.pointAt} bars={bars} onChange={(value) => set("pointAt", value)} />
              <Select
                label="Pointer"
                value={overlay.pointer}
                options={
                  [
                    ["line", "Line and dot"],
                    ["arrow", "Arrow"],
                  ] as const
                }
                onChange={(pointer) => set("pointer", pointer)}
              />
              <ColorField label="Pointer color" value={overlay.lineColor} onChange={(color) => set("lineColor", color)} />
            </div>
          ) : null}
          <Check label="Color by performance" checked={overlay.perfColor} onChange={(on) => set("perfColor", on)} />
          <PerfColorFields on={overlay.perfColor} upDown={upDown} />
          <TextStyleControls style={overlay.style} onChange={(change) => onChange((o) => void (o.type === "callout" && change(o.style)))} maxSize={160} />
        </>
      ) : null}

      {overlay.type === "arrow" ? (
        <>
          <div className={grid2}>
            <ColorField label="Color" value={overlay.color} onChange={(color) => set("color", color)} />
            <Select
              label="Shape"
              value={overlay.shape}
              options={
                [
                  ["curve", "Curve"],
                  ["straight", "Straight"],
                ] as const
              }
              onChange={(shape) => set("shape", shape)}
            />
            {overlay.shape === "curve" ? (
              <Select
                label="Swoop"
                value={overlay.curve}
                options={
                  [
                    ["hockey", "Hockey stick (OxfordHub)"],
                    ["arc", "Arc"],
                  ] as const
                }
                onChange={(curve) => set("curve", curve)}
              />
            ) : null}
            {overlay.shape === "curve" ? <Range label="Curve" value={Math.round(overlay.bend * 100)} min={-100} max={100} onChange={(v) => set("bend", v / 100)} /> : null}
            <Range label="Thickness" value={overlay.width} min={1} max={60} onChange={(v) => set("width", v)} />
            <Select
              label="Head"
              value={overlay.head}
              options={
                [
                  ["filled", "Filled"],
                  ["open", "Open"],
                  ["none", "None"],
                ] as const
              }
              onChange={(head) => set("head", head)}
            />
            {overlay.head !== "none" ? <Range label="Head size" value={overlay.headSize} min={1} max={10} step={0.1} onChange={(v) => set("headSize", v)} /> : null}
          </div>
          <div className="flex flex-wrap gap-x-4">
            <Check label="Tapered (thin at the tail)" checked={overlay.taper} onChange={(on) => set("taper", on)} />
            <Check label="Color by performance (points down on a loss)" checked={overlay.perfColor} onChange={(on) => set("perfColor", on)} />
          </div>
          <PerfColorFields on={overlay.perfColor} upDown={upDown} />
          <p className="text-xs text-muted">Drag the blue dots on the chart to move the ends.</p>
        </>
      ) : null}

      {overlay.type === "dot" ? (
        <>
          <div className={grid2}>
            <ColorField label="Color" value={overlay.color} onChange={(color) => set("color", color)} />
            <Range label="Size" value={overlay.radius} min={1} max={80} onChange={(v) => set("radius", v)} />
          </div>
          <BarPicker label="At" value={overlay.at} bars={bars} onChange={(value) => set("at", value)} />
          <div className="flex flex-wrap gap-x-4">
            <Check label="Hollow" checked={overlay.hollow} onChange={(on) => set("hollow", on)} />
            <Check label="Color by performance" checked={overlay.perfColor} onChange={(on) => set("perfColor", on)} />
          </div>
          <PerfColorFields on={overlay.perfColor} upDown={upDown} />
          {overlay.hollow ? <OptionalColor label="Own center color" value={overlay.fill} fallback="#ffffff" onChange={(color) => set("fill", color)} /> : null}
          <OptionalColor label="Halo" value={overlay.ring} fallback="rgba(255,255,255,0.25)" onChange={(color) => set("ring", color)} />
          <div>
            <Label htmlFor="dot-label">Label</Label>
            <Input id="dot-label" value={overlay.label} maxLength={80} onChange={(event) => set("label", event.target.value)} placeholder="{end}" />
          </div>
          {overlay.label ? (
            <TextStyleControls style={overlay.labelStyle} onChange={(change) => onChange((o) => void (o.type === "dot" && change(o.labelStyle)))} maxSize={120} />
          ) : null}
        </>
      ) : null}

      {overlay.type === "band" ? <BandControls overlay={overlay} bars={bars} onChange={onChange} /> : null}

      {overlay.type === "image" ? (
        <div className={grid2}>
          <Range label="Width" value={Math.round(overlay.w * 100)} min={2} max={60} onChange={(v) => set("w", v / 100)} format={(v) => `${v}%`} />
          <Range label="Opacity" value={Math.round(overlay.opacity * 100)} min={10} max={100} onChange={(v) => set("opacity", v / 100)} format={(v) => `${v}%`} />
        </div>
      ) : null}
    </div>
  );
}

function BandControls({ overlay, bars, onChange }: { overlay: BandOverlay; bars: readonly ChartBar[]; onChange: OverlayChange }) {
  const set = (change: (o: BandOverlay) => void) => onChange((o) => void (o.type === "band" && change(o)));
  return (
    <>
      <div className={grid2}>
        <BarPicker label="From" value={overlay.from} bars={bars} allowExtremes={false} onChange={(value) => set((o) => void (o.from = value))} />
        <BarPicker label="To" value={overlay.to} bars={bars} allowExtremes={false} onChange={(value) => set((o) => void (o.to = value))} />
        <ColorField label="Fill" value={overlay.fill} onChange={(color) => set((o) => void (o.fill = color))} />
        <Range label="Opacity" value={overlay.opacity} min={0} max={1} step={0.05} onChange={(v) => set((o) => void (o.opacity = v))} />
      </div>
      <OptionalColor label="Edge lines" value={overlay.border} fallback="#4ade80" onChange={(color) => set((o) => void (o.border = color))} />
    </>
  );
}
