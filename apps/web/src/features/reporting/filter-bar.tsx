"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import type { FilterKey, FilterOption } from "./queries";
import { GROUPS, MARKETS, PUB_TYPES, type Group, type MarketKey, type PubTypeKey } from "./view-options";

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: "aff", label: "Affiliate" },
  { key: "item", label: "Item code" },
  { key: "cc", label: "Creative code" },
  { key: "ct", label: "Channel type" },
  { key: "ch", label: "Channel" },
  { key: "ven", label: "Vendor" },
];

type ViewState = { from: string; to: string; ptype: PubTypeKey; market: MarketKey; group: Group; sort: string; dir: string; selected: Record<string, string[]> };

const iso = (d: Date) => d.toISOString().slice(0, 10);
function shift(day: string, days: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return iso(d);
}
/** Yesterday in New York. */
function yesterday(): string {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
  return shift(today, -1);
}

export function presets(): { label: string; from: string; to: string }[] {
  const y = yesterday();
  const [yy, mm] = y.split("-");
  const lastMonthEnd = shift(`${yy}-${mm}-01`, -1);
  return [
    { label: "Yesterday", from: y, to: y },
    { label: "Last 7 days", from: shift(y, -6), to: y },
    { label: "Last 30 days", from: shift(y, -29), to: y },
    { label: "Month to date", from: `${yy}-${mm}-01`, to: y },
    { label: "Last month", from: `${lastMonthEnd.slice(0, 7)}-01`, to: lastMonthEnd },
    { label: "Year to date", from: `${yy}-01-01`, to: y },
    { label: "All time", from: "2022-01-01", to: y },
  ];
}

const pill = "inline-flex min-h-10 items-center gap-1.5 whitespace-nowrap rounded-lg border px-3 text-sm";
const menu = "absolute left-0 z-30 mt-1 w-72 max-w-[calc(100vw-2rem)] rounded-lg border border-line bg-white p-2 shadow-lg";

export function MultiSelect({ label, options, selected, onChange }: { label: string; options: FilterOption[]; selected: string[]; onChange: (values: string[]) => void }) {
  const [query, setQuery] = useState("");
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (q ? options.filter((o) => o.label.toLowerCase().includes(q)) : options).slice(0, 300);
  }, [options, query]);
  const active = selected.length > 0;
  return (
    <details className="relative min-w-0">
      <summary className={`${pill} cursor-pointer list-none [&::-webkit-details-marker]:hidden ${active ? "border-[#9db4ff] bg-[#eef2ff] text-[#1e3a8a]" : "border-line bg-white"}`}>
        {label} <span className={active ? "font-semibold" : "text-muted"}>{active ? (selected.length === 1 ? options.find((o) => o.value === selected[0])?.label ?? selected[0] : `${selected.length} selected`) : "All"}</span>
        <span aria-hidden>▾</span>
      </summary>
      <div className={menu}>
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`Search ${label.toLowerCase()}`} aria-label={`Search ${label.toLowerCase()}`} className="pc-control w-full" />
        <div className="mt-1 max-h-64 overflow-y-auto">
          {shown.length === 0 ? <p className="px-2 py-3 text-sm text-muted">Nothing matches.</p> : null}
          {shown.map((o) => (
            <label key={o.value} className="flex min-h-9 cursor-pointer items-center gap-2 rounded px-2 text-sm hover:bg-canvas">
              <input type="checkbox" checked={selected.includes(o.value)} onChange={(e) => onChange(e.target.checked ? [...selected, o.value] : selected.filter((v) => v !== o.value))} />
              <span className="min-w-0 [overflow-wrap:anywhere]">{o.label}</span>
            </label>
          ))}
        </div>
        <div className="mt-1 flex justify-between border-t border-line pt-1 text-xs">
          <button type="button" className="rounded px-2 py-1.5 font-semibold text-accent hover:bg-canvas" onClick={() => onChange([...new Set([...selected, ...shown.map((o) => o.value)])])}>
            Select all{query ? " shown" : ""}
          </button>
          <button type="button" className="rounded px-2 py-1.5 font-semibold text-accent hover:bg-canvas" onClick={() => onChange([])}>
            Clear
          </button>
        </div>
      </div>
    </details>
  );
}

function dayLabel(day: string): string {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/** Filters, date range and the Creative code / Pub toggle. Every change updates the URL, and the page re-queries. */
export function SalesFilterBar({ view, options, status }: { view: ViewState; options: Record<FilterKey, FilterOption[]>; status: { text: string; warn: boolean } }) {
  const router = useRouter();
  const bar = useOneOpen();
  const [pending, startTransition] = useTransition();
  const [state, setState] = useState(view);

  function go(next: ViewState) {
    setState(next);
    const params = new URLSearchParams({ from: next.from, to: next.to });
    if (next.ptype !== "all") params.set("ptype", next.ptype);
    params.set("mkt", next.market);
    for (const f of FILTERS) for (const value of next.selected[f.key] ?? []) params.append(f.key, value);
    if (next.group !== "creative") params.set("group", next.group);
    params.set("sort", next.group === "pub" && next.sort === "key" ? "pub" : next.group === "affiliate" && next.sort === "pub" ? "key" : next.sort);
    params.set("dir", next.dir);
    startTransition(() => router.replace(`/reporting?${params}`, { scroll: false }));
  }

  const anyFilter = FILTERS.some((f) => (state.selected[f.key] ?? []).length > 0);
  return (
    <div ref={bar} className={`rounded-xl border border-line bg-white ${pending ? "opacity-70" : ""}`} aria-busy={pending}>
      <div className="flex flex-wrap gap-2 p-3">
        <DateRangeFilter from={state.from} to={state.to} onChange={(from, to) => go({ ...state, from, to })} />
        {FILTERS.map((f) => (
          <MultiSelect key={f.key} label={f.label} options={options[f.key] ?? []} selected={state.selected[f.key] ?? []} onChange={(values) => go({ ...state, selected: { ...state.selected, [f.key]: values } })} />
        ))}
        {anyFilter ? (
          <button type="button" className="min-h-10 px-2 text-sm font-semibold text-accent" onClick={() => go({ ...state, selected: {} })}>
            Clear filters
          </button>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-line px-3 py-2">
        <div className="flex flex-wrap items-center gap-3">
          <Segmented id="market" label="Market" options={MARKETS} value={state.market} onChange={(market) => go({ ...state, market, selected: {} })} />
          <Segmented id="group-by" label="Group by" options={GROUPS} value={state.group} onChange={(group) => go({ ...state, group })} />
          <Segmented id="pub-type" label="Pub type" options={PUB_TYPES} value={state.ptype} onChange={(ptype) => go({ ...state, ptype })} />
        </div>
        <span className={`text-xs ${status.warn ? "font-semibold text-[#93370d]" : "text-muted"}`}>{status.text}</span>
      </div>
    </div>
  );
}

/** A filter bar's ref: one dropdown open at a time; Esc or a click outside closes it. */
export function useOneOpen() {
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = bar.current;
    if (!root) return;
    const all = () => Array.from(root.querySelectorAll("details"));
    const onToggle = (event: Event) => {
      const opened = event.target as HTMLDetailsElement;
      if (opened.open) for (const d of all()) if (d !== opened) d.open = false;
    };
    const closeAll = () => all().forEach((d) => (d.open = false));
    const onClick = (event: MouseEvent) => {
      if (!root.contains(event.target as Node)) closeAll();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeAll();
    };
    root.addEventListener("toggle", onToggle, true);
    document.addEventListener("click", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      root.removeEventListener("toggle", onToggle, true);
      document.removeEventListener("click", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, []);
  return bar;
}

/** The Date dropdown: quick ranges and a from/to pair. */
export function DateRangeFilter({ from, to, onChange, ranges = presets() }: { from: string; to: string; onChange: (from: string, to: string) => void; ranges?: { label: string; from: string; to: string }[] }) {
  return (
    <details className="relative min-w-0">
      <summary className={`${pill} cursor-pointer list-none border-line bg-white [&::-webkit-details-marker]:hidden`}>
        Date <span className="font-semibold">{from === to ? dayLabel(from) : `${dayLabel(from)} – ${dayLabel(to)}`}</span>
        <span aria-hidden>▾</span>
      </summary>
      <div className={menu}>
        <div className="flex flex-wrap gap-1">
          {ranges.map((p) => (
            <button key={p.label} type="button" onClick={() => onChange(p.from, p.to)} className={`rounded-md border px-2 py-1 text-xs ${from === p.from && to === p.to ? "border-[#9db4ff] bg-[#eef2ff] font-semibold text-[#1e3a8a]" : "border-line hover:bg-canvas"}`}>
              {p.label}
            </button>
          ))}
        </div>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <label className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-muted">
            From
            <input type="date" className="pc-control" value={from} max={to} onChange={(e) => e.target.value && onChange(e.target.value, to)} />
          </label>
          <label className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-muted">
            To
            <input type="date" className="pc-control" value={to} min={from} onChange={(e) => e.target.value && onChange(from, e.target.value)} />
          </label>
        </div>
      </div>
    </details>
  );
}

/** A labelled row of buttons where one is chosen (Market, Group by, Pub type). */
export function Segmented<K extends string>({ id, label, options, value, onChange }: { id: string; label: string; options: readonly { key: K; label: string }[]; value: K; onChange: (key: K) => void }) {
  return (
    <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
      <span className="text-sm text-muted" id={id}>
        {label}
      </span>
      <div role="group" aria-labelledby={id} className="inline-flex max-w-full overflow-x-auto rounded-lg border border-line">
        {options.map((o) => (
          <button key={o.key} type="button" aria-pressed={value === o.key} onClick={() => onChange(o.key)} className={`min-h-9 px-3 text-sm font-semibold ${value === o.key ? "bg-ink text-white" : "bg-white text-muted hover:bg-canvas"}`}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}
