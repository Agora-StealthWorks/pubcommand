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

function presets(): { label: string; from: string; to: string }[] {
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

function MultiSelect({ label, options, selected, onChange }: { label: string; options: FilterOption[]; selected: string[]; onChange: (values: string[]) => void }) {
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
  const bar = useRef<HTMLDivElement>(null);

  // One dropdown open at a time; Esc or a click outside closes it.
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
        <details className="relative min-w-0">
          <summary className={`${pill} cursor-pointer list-none border-line bg-white [&::-webkit-details-marker]:hidden`}>
            Date <span className="font-semibold">{state.from === state.to ? dayLabel(state.from) : `${dayLabel(state.from)} – ${dayLabel(state.to)}`}</span>
            <span aria-hidden>▾</span>
          </summary>
          <div className={menu}>
            <div className="flex flex-wrap gap-1">
              {presets().map((p) => (
                <button key={p.label} type="button" onClick={() => go({ ...state, from: p.from, to: p.to })} className={`rounded-md border px-2 py-1 text-xs ${state.from === p.from && state.to === p.to ? "border-[#9db4ff] bg-[#eef2ff] font-semibold text-[#1e3a8a]" : "border-line hover:bg-canvas"}`}>
                  {p.label}
                </button>
              ))}
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <label className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-muted">
                From
                <input type="date" className="pc-control" value={state.from} max={state.to} onChange={(e) => e.target.value && go({ ...state, from: e.target.value })} />
              </label>
              <label className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-muted">
                To
                <input type="date" className="pc-control" value={state.to} min={state.from} onChange={(e) => e.target.value && go({ ...state, to: e.target.value })} />
              </label>
            </div>
          </div>
        </details>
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
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted" id="market">Market</span>
            <div role="group" aria-labelledby="market" className="inline-flex overflow-hidden rounded-lg border border-line">
              {MARKETS.map((m) => (
                <button key={m.key} type="button" aria-pressed={state.market === m.key} onClick={() => go({ ...state, market: m.key, selected: {} })} className={`min-h-9 px-3 text-sm font-semibold ${state.market === m.key ? "bg-ink text-white" : "bg-white text-muted hover:bg-canvas"}`}>
                  {m.label}
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted" id="group-by">Group by</span>
            <div role="group" aria-labelledby="group-by" className="inline-flex overflow-hidden rounded-lg border border-line">
              {GROUPS.map((g) => (
                <button key={g.key} type="button" aria-pressed={state.group === g.key} onClick={() => go({ ...state, group: g.key })} className={`min-h-9 px-3 text-sm font-semibold ${state.group === g.key ? "bg-ink text-white" : "bg-white text-muted hover:bg-canvas"}`}>
                  {g.label}
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted" id="pub-type">Pub type</span>
            <div role="group" aria-labelledby="pub-type" className="inline-flex overflow-hidden rounded-lg border border-line">
              {PUB_TYPES.map((t) => (
                <button key={t.key} type="button" aria-pressed={state.ptype === t.key} onClick={() => go({ ...state, ptype: t.key })} className={`min-h-9 px-3 text-sm font-semibold ${state.ptype === t.key ? "bg-ink text-white" : "bg-white text-muted hover:bg-canvas"}`}>
                  {t.label}
                </button>
              ))}
            </div>
          </div>
        </div>
        <span className={`text-xs ${status.warn ? "font-semibold text-[#93370d]" : "text-muted"}`}>{status.text}</span>
      </div>
    </div>
  );
}
