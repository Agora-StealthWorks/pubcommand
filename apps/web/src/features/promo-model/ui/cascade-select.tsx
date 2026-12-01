"use client";

import type { ReactNode } from "react";

/**
 * A select that re-submits its (GET) form when it changes, so the server sends back the cascaded options of the other
 * pickers. `clears` names fields to empty first (a new publisher clears the publication and guru). Without
 * JavaScript the form's own button does the same.
 */
export function CascadeSelect({ name, defaultValue, clears = [], className, children, ...rest }: { name: string; defaultValue: string; clears?: string[]; className?: string; children: ReactNode; id?: string; "aria-label"?: string }) {
  return (
    <select
      {...rest}
      name={name}
      defaultValue={defaultValue}
      className={className}
      onChange={(event) => {
        const form = event.currentTarget.form;
        if (!form) return;
        for (const field of clears) {
          const el = form.elements.namedItem(field);
          if (el instanceof HTMLSelectElement || el instanceof HTMLInputElement) el.value = "";
        }
        form.requestSubmit();
      }}
    >
      {children}
    </select>
  );
}
