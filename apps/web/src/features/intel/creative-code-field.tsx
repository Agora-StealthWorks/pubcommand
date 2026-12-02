"use client";

import { Input, Label } from "@pubcommand/ui";
import { useState } from "react";

/**
 * The creative code box with its Non-Agora checkbox: a Non-Agora promo has no creative code, so ticking the box hides
 * the code field (the server ignores any code then), and unticking it shows the field again.
 */
export function CreativeCodeField(props: { id: string; defaultCode?: string | null; defaultNonAgora?: boolean; layout: "stacked" | "inline" }) {
  const [nonAgora, setNonAgora] = useState(Boolean(props.defaultNonAgora));
  const checkbox = (
    <label className="flex items-center gap-1.5 text-xs text-muted">
      <input type="checkbox" name="nonAgora" value="1" checked={nonAgora} onChange={(event) => setNonAgora(event.target.checked)} /> Non-Agora (no creative code)
    </label>
  );
  if (props.layout === "inline") {
    return (
      <div className="flex min-w-0 flex-col gap-1 sm:max-w-52">
        {nonAgora ? null : <Input id={props.id} name="creativeCode" defaultValue={props.defaultCode ?? ""} placeholder="Creative code (optional)" aria-label="Creative code" maxLength={120} className="min-w-0 font-mono" />}
        {checkbox}
      </div>
    );
  }
  return (
    <div className="min-w-0">
      {nonAgora ? null : (
        <>
          <Label htmlFor={props.id}>Creative code</Label>
          <Input id={props.id} name="creativeCode" defaultValue={props.defaultCode ?? ""} placeholder="e.g. WBIL6B01" maxLength={120} className="mt-1 font-mono" />
        </>
      )}
      <div className={nonAgora ? "" : "mt-1"}>{checkbox}</div>
    </div>
  );
}
