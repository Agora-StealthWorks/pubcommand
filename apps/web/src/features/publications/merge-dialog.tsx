"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { useFormStatus } from "react-dom";
import { mergeRecordsAction, previewMergeAction } from "./bulk-actions";
import type { MergeCount, MergeKind, MergePlan } from "./merge-records";

/**
 * The "Merge N…" popup of a list with tick boxes (the Publications directories and iSpy → Lists). It reads the ticked
 * rows, asks the server for the plan (merge-records.ts planMerge), lets the person pick the one to keep (the plan is
 * asked again for that keeper), shows what moves, any refusal or tick it needs, and posts the merge. Rendered into
 * <body> so its form is never inside the directory's bulk-remove form.
 */

const count = (c: MergeCount) => `${c.n.toLocaleString("en-US")} ${c.n === 1 ? c.label : c.plural ?? `${c.label}s`}`;
const counts = (cs: MergeCount[]) => cs.filter((c) => c.n > 0).map(count).join(", ");

function ConfirmButton({ name, disabled }: { name: string; disabled: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={disabled || pending} className="inline-flex min-h-11 items-center justify-center rounded-md bg-accent px-4 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50">
      {pending ? "Merging…" : `Merge into ${name}`}
    </button>
  );
}

export function MergeDialog({ kind, ids, back, many, onClose }: { kind: MergeKind; ids: string[]; back: string; many: string; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [plan, setPlan] = useState<MergePlan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ack, setAck] = useState(false);
  const [loading, startLoading] = useTransition();

  const load = (keeperId: string | null) =>
    startLoading(async () => {
      const result = await previewMergeAction(kind, ids, keeperId).catch(() => ({ error: "Could not load the preview. Try again." }));
      if ("error" in result) {
        setError(result.error);
        return;
      }
      setError(null);
      setAck(false);
      setPlan(result);
    });

  useEffect(() => {
    ref.current?.showModal();
    load(null);
    // Load once for the ticked rows; a new keeper loads again from the radio buttons.
  }, []);

  const keeper = plan?.records.find((r) => r.id === plan.keeperId);
  const blocked = !plan || !!plan.refusal || (!!plan.ack && !ack) || loading;

  return createPortal(
    <dialog
      ref={ref}
      aria-label={`Merge ${ids.length} ${many}`}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === ref.current) ref.current?.close();
      }}
      className="m-auto w-[calc(100vw-2rem)] max-w-2xl rounded-xl border border-line bg-white p-0 text-left text-ink shadow-xl backdrop:bg-black/40"
    >
      <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
        <h3 className="text-base font-semibold">Merge {ids.length} {many}</h3>
        <button type="button" onClick={() => ref.current?.close()} aria-label="Close" className="inline-flex h-9 w-9 items-center justify-center rounded-md text-lg hover:bg-canvas">
          ×
        </button>
      </div>
      <form action={mergeRecordsAction} className="max-h-[75vh] overflow-y-auto p-4">
        <input type="hidden" name="kind" value={kind} />
        <input type="hidden" name="back" value={back} />
        {plan?.records.map((r) => <input key={r.id} type="hidden" name="ids" value={r.id} />)}
        {error ? <p className="mb-3 rounded-md border border-[#fecdca] bg-[#fef3f2] px-3 py-2 text-sm text-[#912018]" role="alert">{error}</p> : null}
        {!plan ? <p className="text-sm text-muted">{loading ? "Loading…" : null}</p> : null}
        {plan ? (
          <>
            <fieldset>
              <legend className="mb-2 text-sm font-semibold">Which one do you keep?</legend>
              <ul className="flex flex-col gap-2">
                {plan.records.map((r) => (
                  <li key={r.id}>
                    <label className={`flex cursor-pointer items-start gap-3 rounded-md border px-3 py-2 ${r.id === plan.keeperId ? "border-accent bg-[#f5f8ff]" : "border-line hover:bg-canvas"}`}>
                      <input type="radio" name="keeper" value={r.id} checked={r.id === plan.keeperId} onChange={() => load(r.id)} className="mt-1 h-4 w-4" />
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold [overflow-wrap:anywhere]">
                          {r.name}
                          {r.id === plan.defaultKeeperId ? <span className="ml-2 text-xs font-normal text-muted">(suggested)</span> : null}
                        </span>
                        {r.facts.length ? <span className="block text-xs text-muted">{r.facts.join(" · ")}</span> : null}
                        <span className="block text-xs text-muted">{counts(r.counts) || "Nothing linked yet"}</span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </fieldset>
            <div className="mt-4 rounded-md border border-line bg-canvas px-3 py-2 text-sm">
              <p>
                <strong>These move into {keeper?.name}:</strong> {counts(plan.moves) || "nothing linked (only the names)"}.
              </p>
              {plan.aliasesAdded.length ? (
                <p className="mt-1">
                  <strong>{kind === "list" ? "Other names added" : "Also called, added"}:</strong> {plan.aliasesAdded.join(", ")}
                </p>
              ) : null}
              {plan.notes.map((n) => (
                <p key={n} className="mt-1">{n}</p>
              ))}
            </div>
            {plan.refusal ? <p className="mt-3 rounded-md border border-[#fecdca] bg-[#fef3f2] px-3 py-2 text-sm text-[#912018]" role="alert"><strong>Can&apos;t merge.</strong> {plan.refusal}</p> : null}
            {plan.ack && !plan.refusal ? (
              <label className="mt-3 flex cursor-pointer items-start gap-2 rounded-md border border-[#fedf89] bg-[#fffaeb] px-3 py-2 text-sm text-[#93370d]">
                <input type="checkbox" name="ack" value="1" checked={ack} onChange={(e) => setAck(e.target.checked)} className="mt-0.5 h-4 w-4" />
                <span>{plan.ack}</span>
              </label>
            ) : null}
            <p className="mt-3 text-sm">
              <strong>Merges can&apos;t be undone.</strong> The others are removed, not erased: the platform team can recover them by hand. Every merge is logged.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <ConfirmButton name={keeper?.name ?? "the one kept"} disabled={blocked} />
              <button type="button" onClick={() => ref.current?.close()} className="inline-flex min-h-11 items-center justify-center rounded-md border border-line bg-white px-4 text-sm font-semibold hover:bg-canvas">
                Cancel
              </button>
            </div>
          </>
        ) : null}
      </form>
    </dialog>,
    document.body,
  );
}
