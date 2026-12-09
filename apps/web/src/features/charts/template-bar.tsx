"use client";

/**
 * The template picker above the chart, as the OxfordHub Chart Builder had it: Promo / Publication / Mine tabs,
 * ◀ name ▶ to step through the tab, and a strip of small previews drawn with the chart's own data.
 */
import { useMemo, useState } from "react";
import { renderChartSvg, type ChartMeta } from "../../../../../modules/charts/render";
import { applyStyle, type ChartSpec, type StyleSpec } from "../../../../../modules/charts/spec";
import type { ChartBar } from "../../../../../modules/charts/tokens";

export type BarTemplate = { id: string; name: string; category: string; style: StyleSpec; locked?: boolean; kind?: "app" | "org" | "team"; mine?: boolean };
type Tab = "PROMO" | "PUBLICATION" | "TEAM" | "MINE";

const TABS: ReadonlyArray<readonly [Tab, string]> = [
  ["PROMO", "Promo"],
  ["PUBLICATION", "Publication"],
  ["TEAM", "Team"],
  ["MINE", "Mine"],
];

/** Promo and Publication list the predefined templates (app-wide and the organization's); Team lists everyone else's. */
const predefined = (template: BarTemplate) => template.kind !== "team";

function tabOf(template: BarTemplate | null): Tab {
  if (template && !predefined(template)) return template.mine ? "MINE" : "TEAM";
  return template?.category === "PUBLICATION" ? "PUBLICATION" : "PROMO";
}

function inTab(template: BarTemplate, tab: Tab): boolean {
  if (tab === "MINE") return Boolean(template.mine);
  if (tab === "TEAM") return !predefined(template);
  return predefined(template) && (tab === "PUBLICATION" ? template.category === "PUBLICATION" : template.category !== "PUBLICATION");
}

export function TemplateBar({
  templates,
  spec,
  bars,
  meta,
  onPick,
  allHref = "/charts/templates",
}: {
  allHref?: string;
  templates: readonly BarTemplate[];
  spec: ChartSpec;
  bars: readonly ChartBar[];
  meta: ChartMeta;
  onPick: (template: BarTemplate) => void;
}) {
  const current = templates.find((template) => template.id === spec.templateId) ?? null;
  const [tab, setTab] = useState<Tab>(tabOf(current));
  const shown = useMemo(() => templates.filter((template) => inTab(template, tab)), [templates, tab]);
  const tabs = TABS.filter(([value]) => value === "PROMO" || value === "PUBLICATION" || templates.some((template) => inTab(template, value)) || tab === value);

  // Previews use the chart's data and title but each template's own look and size. Redrawn only when the data or the tab changes.
  const base = useMemo(() => ({ data: spec.data, title: spec.title, pctDecimals: spec.pctDecimals, lossWord: spec.lossWord }), [spec.data, spec.title, spec.pctDecimals, spec.lossWord]);
  const thumbs = useMemo(() => {
    const out: Record<string, string> = {};
    for (const template of shown) {
      const look = applyStyle({ ...spec, ...base, overlays: [], lineLabels: false, lineLabelPos: {} } as ChartSpec, template.style, template.id);
      look.size = { preset: "custom", w: template.style.design.w, h: template.style.design.h };
      out[template.id] = renderChartSvg({ spec: look, bars, meta, idPrefix: `tpl-${template.id.slice(0, 8)}`, imageHref: (id) => `/charts/assets/${id}` }).replace(/width="\d+" height="\d+"/, 'width="100%" height="100%"');
    }
    return out;
    // `spec` is read only for its shape (size, data, title come from `base`); each look comes from its template.
  }, [shown, base, bars, meta]);

  function step(direction: 1 | -1) {
    if (!shown.length) return;
    const index = shown.findIndex((template) => template.id === spec.templateId);
    const next = shown[(index + direction + shown.length) % shown.length];
    if (next) onPick(next);
  }

  return (
    <div className="rounded-xl border border-line bg-white p-3" data-testid="template-bar">
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex overflow-hidden rounded-md border border-line" role="tablist" aria-label="Template category">
          {tabs.map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={tab === value}
              onClick={() => setTab(value)}
              className={`min-h-9 px-3 text-sm font-semibold ${tab === value ? "bg-accent text-white" : "bg-white text-ink hover:bg-canvas"}`}
            >
              {label}
            </button>
          ))}
        </div>
        <button type="button" title="Previous template" aria-label="Previous template" onClick={() => step(-1)} disabled={shown.length < 2} className="min-h-9 rounded-md border border-line px-2.5 text-sm disabled:opacity-40">
          ◀
        </button>
        <span className="min-w-0 max-w-[16rem] truncate text-sm font-semibold text-ink" title={current?.name}>
          {current ? current.name : "Custom"}
        </span>
        <button type="button" title="Next template" aria-label="Next template" onClick={() => step(1)} disabled={shown.length < 2} className="min-h-9 rounded-md border border-line px-2.5 text-sm disabled:opacity-40">
          ▶
        </button>
        <a href={allHref} className="ml-auto text-sm font-semibold text-accent">
          All templates
        </a>
      </div>
      <div className="mt-2 flex gap-2 overflow-x-auto pb-1">
        {shown.map((template) => (
          <button
            key={template.id}
            type="button"
            onClick={() => onPick(template)}
            title={template.name}
            className={`w-32 shrink-0 overflow-hidden rounded-md border text-left ${template.id === spec.templateId ? "border-accent ring-2 ring-accent" : "border-line hover:border-ink"}`}
          >
            <span className="block aspect-[2/1] w-full overflow-hidden bg-canvas [&_svg]:block [&_svg]:h-full [&_svg]:w-full" dangerouslySetInnerHTML={{ __html: thumbs[template.id] ?? "" }} />
            <span className="block truncate px-1.5 py-1 text-xs font-semibold text-ink">
              {template.locked ? "🔒 " : ""}
              {template.name}
            </span>
          </button>
        ))}
        {!shown.length ? (
          <p className="py-2 text-sm text-muted">{tab === "MINE" ? "You haven’t saved any templates yet: style a chart and click “Save as template”." : "No templates here yet."}</p>
        ) : null}
      </div>
    </div>
  );
}
