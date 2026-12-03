"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { DateRangeFilter, MultiSelect, Segmented, useOneOpen } from "../reporting/filter-bar";
import { MARKETS, type MarketKey } from "../reporting/view-options";
import { MAIL_FILTERS, MAIL_GROUPS, MAIL_SEEN, type MailFilterKey, type MailGroup, type MailSeenKey } from "./view-options";

type State = { from: string; to: string; market: MarketKey; seen: MailSeenKey; group: MailGroup; sort: string; dir: string; selected: Record<string, string[]> };

/** Reporting → Mailings filters: the same bar as Sales (date, dropdowns, Market and Group by buttons). Every change updates the URL. */
export function MailingsFilterBar({ view, options, status, lockedMarket }: { view: State; options: Record<MailFilterKey, { value: string; label: string }[]>; status: string; lockedMarket: boolean }) {
  const router = useRouter();
  const bar = useOneOpen();
  const [pending, startTransition] = useTransition();
  const [state, setState] = useState(view);

  function go(next: State) {
    setState(next);
    const params = new URLSearchParams({ from: next.from, to: next.to });
    if (!lockedMarket) params.set("mkt", next.market);
    if (next.seen !== "all") params.set("seen", next.seen);
    for (const f of MAIL_FILTERS) for (const value of next.selected[f.key] ?? []) params.append(f.key, value);
    if (next.group !== "send") params.set("group", next.group);
    params.set("sort", next.group !== "send" && next.group !== "day" && next.sort === "date" ? "revenue" : next.sort);
    params.set("dir", next.dir);
    startTransition(() => router.replace(`/reporting/mailings?${params}`, { scroll: false }));
  }

  const anyFilter = MAIL_FILTERS.some((f) => (state.selected[f.key] ?? []).length > 0) || state.seen !== "all";
  return (
    <div ref={bar} className={`rounded-xl border border-line bg-white ${pending ? "opacity-70" : ""}`} aria-busy={pending}>
      <div className="flex flex-wrap gap-2 p-3">
        <DateRangeFilter from={state.from} to={state.to} onChange={(from, to) => go({ ...state, from, to })} />
        {MAIL_FILTERS.map((f) => (
          <MultiSelect key={f.key} label={f.label} options={options[f.key] ?? []} selected={state.selected[f.key] ?? []} onChange={(values) => go({ ...state, selected: { ...state.selected, [f.key]: values } })} />
        ))}
        {anyFilter ? (
          <button type="button" className="min-h-10 px-2 text-sm font-semibold text-accent" onClick={() => go({ ...state, selected: {}, seen: "all" })}>
            Clear filters
          </button>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-line px-3 py-2">
        <div className="flex flex-wrap items-center gap-3">
          {lockedMarket ? null : <Segmented id="mail-market" label="Market" options={MARKETS} value={state.market} onChange={(market) => go({ ...state, market, selected: {} })} />}
          <Segmented id="mail-group" label="Group by" options={MAIL_GROUPS} value={state.group} onChange={(group) => go({ ...state, group })} />
          <Segmented id="mail-seen" label="iSpy" options={MAIL_SEEN} value={state.seen} onChange={(seen) => go({ ...state, seen })} />
        </div>
        <span className="text-xs text-muted">{status}</span>
      </div>
    </div>
  );
}
