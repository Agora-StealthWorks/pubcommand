"use client";

import { Input, Label } from "@pubcommand/ui";
import { useState } from "react";
import { BADGE_ICON_MAX, BADGE_NAME_MAX, badgeColor } from "../../../../../modules/rooms/badges";
import { BadgeChip } from "./badge-chip";

/** The badge's name, color and icon, with a live preview of the chip as it shows in chat. */
export function BadgeLookFields({ idPrefix, name, color, icon }: { idPrefix: string; name: string; color: string; icon: string }) {
  const [look, setLook] = useState({ name, color, icon });
  const shown = { name: look.name.trim() || "Badge name", color: badgeColor(look.color) ?? color, icon: look.icon.trim() };
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-[1fr_auto_8rem]">
        <div className="space-y-1.5">
          <Label htmlFor={`${idPrefix}-name`}>Name</Label>
          <Input
            id={`${idPrefix}-name`}
            name="name"
            required
            maxLength={BADGE_NAME_MAX}
            value={look.name}
            onChange={(e) => setLook((l) => ({ ...l, name: e.target.value }))}
            placeholder="Alpha member"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`${idPrefix}-color`}>Color</Label>
          <input
            id={`${idPrefix}-color`}
            name="color"
            type="color"
            value={shown.color}
            onChange={(e) => setLook((l) => ({ ...l, color: e.target.value }))}
            className="h-11 w-16 cursor-pointer rounded-md border border-line bg-white p-1"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`${idPrefix}-icon`}>Icon (emoji)</Label>
          <Input
            id={`${idPrefix}-icon`}
            name="icon"
            maxLength={BADGE_ICON_MAX}
            value={look.icon}
            onChange={(e) => setLook((l) => ({ ...l, icon: e.target.value }))}
            placeholder="⭐"
          />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 rounded-lg bg-canvas px-3 py-2 text-sm" aria-live="polite">
        <span className="text-xs text-muted">Preview:</span>
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#64748b] text-[10px] font-semibold text-white" aria-hidden="true">
          JD
        </span>
        <b>Jane D.</b>
        <BadgeChip badge={shown} />
        <span className="text-muted">Great call on that trade!</span>
      </div>
    </div>
  );
}
