"use client";

import { useEffect, useRef, useState } from "react";
import { Label } from "@pubcommand/ui";
import { HexColorField } from "@/components/hex-color-input";
import { THEME_FIELDS, THEME_PRESETS } from "../../../../../modules/rooms/rooms";

const COLOURS = THEME_FIELDS.filter((f) => f.kind === "color");

/**
 * The theme editor's Colours: one-click presets, the four main colours, and the rest folded away
 * under "Advanced colours". Each colour reaches the form as a hidden input (#rrggbb).
 */
export function ThemeColours({ initial }: { initial: Record<string, string> }) {
  const [colors, setColors] = useState<Record<string, string>>(() => Object.fromEntries(COLOURS.map((f) => [f.key, initial[f.key] || f.fallback])));
  const hidden = useRef<HTMLInputElement>(null);
  const [changed, setChanged] = useState(0);

  // Tell the live preview and the unsaved-changes guard (they listen for input events on the form).
  useEffect(() => {
    if (changed) hidden.current?.dispatchEvent(new Event("input", { bubbles: true }));
  }, [changed]);

  const set = (next: Record<string, string>) => {
    setColors((now) => ({ ...now, ...next }));
    setChanged((n) => n + 1);
  };

  const field = (key: string, label: string) => (
    <div key={key} className="space-y-1.5">
      <Label htmlFor={`t-${key}`}>{label}</Label>
      <HexColorField id={`t-${key}`} label={label} value={colors[key] ?? null} onChange={(hex) => set({ [key]: hex })} />
    </div>
  );

  return (
    <div className="space-y-3">
      {COLOURS.map((f, i) => (
        <input key={f.key} ref={i === 0 ? hidden : undefined} type="hidden" name={f.key} value={colors[f.key]} />
      ))}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-muted">Start from:</span>
        {THEME_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            onClick={() => set(preset.colors)}
            className="inline-flex min-h-9 items-center gap-2 rounded-md border border-line bg-white px-3 text-sm font-medium hover:bg-canvas"
          >
            <span className="flex overflow-hidden rounded-sm border border-line" aria-hidden="true">
              {[preset.colors.colorPrimary, preset.colors.colorAccent, preset.colors.colorSurface].map((c, i) => (
                <span key={i} className="h-4 w-3" style={{ background: c }} />
              ))}
            </span>
            {preset.label}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{COLOURS.filter((f) => !f.advanced).map((f) => field(f.key, f.label))}</div>
      <details className="rounded-lg border border-line p-3">
        <summary className="min-h-9 cursor-pointer text-sm font-medium">Advanced colours</summary>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">{COLOURS.filter((f) => f.advanced).map((f) => field(f.key, f.label))}</div>
      </details>
    </div>
  );
}
