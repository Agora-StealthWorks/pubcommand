"use client";

import { useCallback, useEffect, useState } from "react";
import { useFormStatus } from "react-dom";
import { MergeDialog } from "./merge-dialog";
import type { MergeKind } from "./merge-records";

/**
 * The bulk bar of a Publications directory. Rows' tick boxes (RecordList `select`) belong to the form `form` and
 * carry `data-bulk={form}`; the table header's box carries `data-bulk-all`. A row appears twice (phone card and
 * table row), so ticking one ticks its twin. Once anything is ticked, a bar sticks to the bottom of the screen:
 * "Remove N selected" (when `consequence` is given), then a confirm step that names the count and what happens;
 * submitting posts the form. With `merge` and two or more ticked, "Merge N…" opens the merge popup (merge-dialog.tsx).
 */

function boxes(form: string): HTMLInputElement[] {
  return Array.from(document.querySelectorAll<HTMLInputElement>(`input[data-bulk="${form}"]`));
}

function SubmitButton({ n, noun }: { n: number; noun: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className="inline-flex min-h-11 items-center justify-center rounded-md bg-[#b42318] px-4 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-60">
      {pending ? "Removing…" : `Yes, remove ${n} ${noun}`}
    </button>
  );
}

export function BulkBar({ form, one, many, consequence, merge }: { form: string; one: string; many: string; consequence?: string; merge?: { kind: MergeKind; back: string } }) {
  const [selected, setSelected] = useState(0);
  const [merging, setMerging] = useState<string[] | null>(null);
  const [total, setTotal] = useState(0);
  const [confirming, setConfirming] = useState(false);

  const recount = useCallback(() => {
    const all = boxes(form);
    const ids = new Set(all.map((b) => b.value));
    const ticked = new Set(all.filter((b) => b.checked).map((b) => b.value));
    setTotal(ids.size);
    setSelected(ticked.size);
    if (!ticked.size) setConfirming(false);
    const allOn = ids.size > 0 && ticked.size === ids.size;
    for (const head of document.querySelectorAll<HTMLInputElement>(`input[data-bulk-all="${form}"]`)) {
      head.checked = allOn;
      head.indeterminate = ticked.size > 0 && !allOn;
    }
  }, [form]);

  const setAll = useCallback(
    (on: boolean) => {
      for (const b of boxes(form)) b.checked = on;
      recount();
    },
    [form, recount],
  );

  useEffect(() => {
    const onChange = (event: Event) => {
      const t = event.target;
      if (!(t instanceof HTMLInputElement)) return;
      if (t.dataset.bulkAll === form) return setAll(t.checked);
      if (t.dataset.bulk !== form) return;
      // Keep the phone card and the table row of the same record in step.
      for (const twin of boxes(form)) if (twin.value === t.value) twin.checked = t.checked;
      recount();
    };
    document.addEventListener("change", onChange);
    recount();
    return () => document.removeEventListener("change", onChange);
  }, [form, recount, setAll]);

  const noun = selected === 1 ? one : many;
  return (
    <>
      {total ? (
        <div className="flex flex-wrap items-center gap-3 border-x border-line bg-white px-3 pb-2 text-sm">
          <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 font-semibold">
            <input type="checkbox" data-bulk-all={form} className="h-4 w-4" />
            Select all on this page
          </label>
          {selected ? <span className="text-muted">{selected} selected</span> : null}
        </div>
      ) : null}
      {selected ? (
        <div role="region" aria-label="Selected records" className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-white/95 px-4 py-3 shadow-[0_-4px_16px_rgba(0,0,0,0.08)] backdrop-blur">
          <div className="mx-auto flex max-w-6xl flex-col gap-2 md:flex-row md:items-center md:justify-between">
            {confirming ? (
              <>
                <p className="text-sm" role="alert">
                  <strong>Remove {selected} {noun}?</strong> {consequence} You can undo it right after.
                </p>
                <div className="flex flex-wrap gap-2">
                  <SubmitButton n={selected} noun={noun} />
                  <button type="button" onClick={() => setConfirming(false)} className="inline-flex min-h-11 items-center justify-center rounded-md border border-line bg-white px-4 text-sm font-semibold hover:bg-canvas">
                    Cancel
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className="text-sm font-semibold">{selected} {noun} selected</p>
                <div className="flex flex-wrap gap-2">
                  {merge && selected >= 2 ? (
                    <button
                      type="button"
                      onClick={() => setMerging([...new Set(boxes(form).filter((b) => b.checked).map((b) => b.value))])}
                      className="inline-flex min-h-11 items-center justify-center rounded-md bg-accent px-4 text-sm font-semibold text-white hover:opacity-90"
                    >
                      Merge {selected}…
                    </button>
                  ) : null}
                  {consequence ? (
                    <button type="button" onClick={() => setConfirming(true)} className="inline-flex min-h-11 items-center justify-center rounded-md bg-[#b42318] px-4 text-sm font-semibold text-white hover:opacity-90">
                      Remove {selected} selected
                    </button>
                  ) : null}
                  <button type="button" onClick={() => setAll(false)} className="inline-flex min-h-11 items-center justify-center rounded-md border border-line bg-white px-4 text-sm font-semibold hover:bg-canvas">
                    Clear selection
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      ) : null}
      {merge && merging ? <MergeDialog kind={merge.kind} ids={merging} back={merge.back} many={many} onClose={() => setMerging(null)} /> : null}
    </>
  );
}
