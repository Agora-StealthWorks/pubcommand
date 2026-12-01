"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { CatalogModel } from "./catalog";

const money = (perM: number) => (perM === 0 ? "free" : perM < 1 ? `$${perM.toFixed(2)}` : `$${perM.toFixed(perM < 10 ? 2 : 0)}`);

export function priceLabel(model: Pick<CatalogModel, "inPerM" | "outPerM">): string {
  return `${money(model.inPerM)} in · ${money(model.outPerM)} out per 1M tokens`;
}

/**
 * Pick any model on OpenRouter: search by name, maker or id; each shows its price per million tokens.
 * Submits the chosen id under `name`. `claudeOnly` lists only Claude models (features that send files or search the web).
 */
export function ModelPicker({
  name,
  models,
  value,
  onChange,
  claudeOnly,
  placeholder = "Search models…",
  allowEmpty,
  label,
  align = "left",
}: {
  name?: string;
  models: CatalogModel[];
  value: string;
  onChange?: (id: string) => void;
  claudeOnly?: boolean;
  placeholder?: string;
  allowEmpty?: boolean;
  label: string;
  /** Open the list toward the left (for a picker at the right edge). */
  align?: "left" | "right";
}) {
  const [selected, setSelected] = useState(value);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const listId = useId();
  const pool = useMemo(() => (claudeOnly ? models.filter((m) => m.claude) : models), [models, claudeOnly]);
  const current = models.find((m) => m.id === selected);

  const results = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const hits = words.length ? pool.filter((m) => words.every((w) => `${m.name} ${m.id} ${m.vendor}`.toLowerCase().includes(w))) : pool;
    return hits.slice(0, 80);
  }, [pool, query]);

  useEffect(() => {
    const close = (event: MouseEvent) => {
      if (box.current && !box.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const choose = (id: string) => {
    setSelected(id);
    onChange?.(id);
    setOpen(false);
    setQuery("");
  };

  return (
    <div ref={box} className="relative w-full min-w-0 sm:w-80">
      {name ? <input type="hidden" name={name} value={selected} /> : null}
      <button
        type="button"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-10 w-full items-center justify-between gap-2 rounded-md border border-line bg-white px-3 py-1.5 text-left text-sm hover:bg-canvas"
      >
        <span className="min-w-0">
          {selected ? (
            <>
              <span className="block truncate font-medium">{current?.name ?? selected}</span>
              <span className="block truncate text-xs text-muted">{current ? `${current.vendor} · ${priceLabel(current)}` : selected}</span>
            </>
          ) : (
            <span className="text-muted">{allowEmpty ? "No model" : "Pick a model"}</span>
          )}
        </span>
        <span aria-hidden className="text-xs text-muted">▾</span>
      </button>
      {open ? (
        <div className={`absolute z-30 mt-1 w-full min-w-[18rem] rounded-md border border-line bg-white shadow-lg sm:w-[26rem] ${align === "right" ? "right-0" : "left-0"}`}>
          <input
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActive((a) => Math.min(a + 1, results.length - 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActive((a) => Math.max(a - 1, 0));
              } else if (e.key === "Enter") {
                e.preventDefault();
                const hit = results[active];
                if (hit) choose(hit.id);
                else if (query.trim()) choose(query.trim());
              } else if (e.key === "Escape") setOpen(false);
            }}
            role="combobox"
            aria-controls={listId}
            aria-expanded
            aria-autocomplete="list"
            aria-label={`Search ${label}`}
            placeholder={placeholder}
            className="w-full border-b border-line px-3 py-2 text-sm outline-none"
          />
          <ul id={listId} role="listbox" className="max-h-80 overflow-auto py-1">
            {allowEmpty ? (
              <li role="option" aria-selected={!selected} onMouseDown={() => choose("")} className="cursor-pointer px-3 py-2 text-sm text-muted hover:bg-canvas">
                No model
              </li>
            ) : null}
            {results.map((m, i) => (
              <li
                key={m.id}
                role="option"
                aria-selected={m.id === selected}
                onMouseDown={() => choose(m.id)}
                onMouseEnter={() => setActive(i)}
                className={`cursor-pointer px-3 py-2 ${i === active ? "bg-[#eef2ff]" : ""} ${m.id === selected ? "font-semibold" : ""}`}
              >
                <span className="flex items-baseline justify-between gap-2 text-sm">
                  <span className="truncate">{m.name}</span>
                  <span className="shrink-0 text-xs text-muted">{m.vendor}</span>
                </span>
                <span className="block truncate text-xs text-muted">
                  {priceLabel(m)}
                  {m.files ? " · reads files" : ""}
                </span>
              </li>
            ))}
            {results.length === 0 ? (
              <li className="px-3 py-3 text-sm text-muted">{query.trim() ? `No match. Press Enter to use "${query.trim()}" as a model id.` : "No models."}</li>
            ) : null}
          </ul>
          <p className="border-t border-line px-3 py-1.5 text-xs text-muted">
            {pool.length} models{claudeOnly ? " (Claude only for this feature)" : ""}. Type to search by name or maker.
          </p>
        </div>
      ) : null}
    </div>
  );
}
