"use client";

import { Label } from "@pubcommand/ui";
import { useState } from "react";

export type LevelOption = { id: string; label: string; description: string };
export type EffectOption = { id: string; label: string };

/**
 * A level picker with the chosen level's plain description underneath. With `effects` (platform
 * agents), choosing Custom shows the effect switches (read is always on).
 */
export function LevelFields({
  levels,
  defaultLevel,
  effects,
  defaultEffects = [],
  id = "agent-level",
  label = "Level",
}: {
  levels: LevelOption[];
  defaultLevel: string;
  effects?: EffectOption[];
  defaultEffects?: string[];
  id?: string;
  label?: string;
}) {
  const [level, setLevel] = useState(defaultLevel);
  const chosen = levels.find((option) => option.id === level);
  return (
    <div className="min-w-0">
      <Label htmlFor={id}>{label}</Label>
      <select id={id} name="level" value={level} onChange={(event) => setLevel(event.target.value)} className="pc-control mt-1 w-full">
        {levels.map((option) => (
          <option key={option.id} value={option.id}>
            {option.label}
          </option>
        ))}
      </select>
      {chosen ? <p className="mt-1 text-xs text-muted">{chosen.description}</p> : null}
      {effects && level === "custom" ? (
        <fieldset className="mt-2 space-y-1 rounded-md border border-line p-2">
          <legend className="px-1 text-xs font-semibold text-muted">What it may do</legend>
          {effects.map((effect) => (
            <label key={effect.id} className="flex min-h-11 items-center gap-2 text-sm">
              <input
                type="checkbox"
                name="effect"
                value={effect.id}
                defaultChecked={effect.id === "read" || defaultEffects.includes(effect.id)}
                disabled={effect.id === "read"}
                className="h-4 w-4"
              />
              {effect.label}
              {effect.id === "read" ? <span className="text-xs text-muted">(always)</span> : null}
            </label>
          ))}
        </fieldset>
      ) : null}
    </div>
  );
}
