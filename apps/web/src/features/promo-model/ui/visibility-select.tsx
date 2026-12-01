"use client";

import { savePromoVisibility } from "../visibility-actions";
import { PROMO_VISIBILITIES, VISIBILITY_LABEL, type VisibilityState } from "../visibility-core";

/**
 * The console's Visibility dropdown: saves as soon as it changes (platform admins only; the server re-checks). A
 * computed value shows "(default)"; a staff choice offers "Reset to default". Without JavaScript the Save button posts.
 */
export function VisibilitySelect({ promoId, state, returnTo, compact = false }: { promoId: string; state: VisibilityState; returnTo: string; compact?: boolean }) {
  const isDefault = state.source === "default";
  const current = isDefault ? "default" : state.value;
  const id = `visibility-${promoId}`;
  return (
    <form action={savePromoVisibility} className={`relative z-10 flex items-center gap-2 ${compact ? "" : "flex-wrap"}`}>
      <input type="hidden" name="promoId" value={promoId} />
      <input type="hidden" name="returnTo" value={returnTo} />
      <label htmlFor={id} className={compact ? "sr-only" : "text-sm font-semibold"}>
        Visibility
      </label>
      <select
        id={id}
        name="visibility"
        defaultValue={current}
        aria-label="Visibility"
        className={`pc-control ${compact ? "min-h-9 max-w-[12rem] text-xs" : "min-h-11 text-sm"}`}
        onChange={(event) => event.currentTarget.form?.requestSubmit()}
      >
        <option value="default">{isDefault ? `${VISIBILITY_LABEL[state.defaultValue]} (default)` : `Reset to default (${VISIBILITY_LABEL[state.defaultValue]})`}</option>
        {PROMO_VISIBILITIES.map((v) => (
          <option key={v} value={v}>
            {VISIBILITY_LABEL[v]}
          </option>
        ))}
      </select>
      <noscript>
        <button type="submit" className="inline-flex min-h-9 items-center rounded-md border border-line bg-white px-3 text-sm font-semibold">
          Save
        </button>
      </noscript>
    </form>
  );
}
