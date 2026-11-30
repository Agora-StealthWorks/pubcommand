"use client";

import { Button, Input, Label, Textarea } from "@pubcommand/ui";
import { useState } from "react";
import { MAX_VARIANTS, MIN_VARIANTS, VARIANT_KEYS } from "../copy-lab-href";
import type { Prefill } from "../copy-lab-data";
import type { PromoFormAction } from "./data";

const ACCEPT = ".docx,.pdf,.txt,.md,image/png,image/jpeg,image/webp";

type Row = { id: number; mode: "paste" | "file" | "version"; label: string; promoId?: string; versionId?: string; words?: number };

/** "New comparison": 2–5 labelled variants (pasted, uploaded, or promo versions from "Open in Copy lab"). */
export function CopyLabNewForm({ action, prefill }: { action: PromoFormAction; prefill: Prefill | null }) {
  const initial: Row[] = (prefill?.variants ?? []).map((v, i) => ({ id: i, mode: "version", label: v.label, promoId: v.promoId, versionId: v.versionId, words: v.words }));
  while (initial.length < MIN_VARIANTS) initial.push({ id: initial.length, mode: "paste", label: "" });
  const [rows, setRows] = useState<Row[]>(initial);
  const [nextId, setNextId] = useState(initial.length);
  const update = (id: number, patch: Partial<Row>) => setRows((all) => all.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  return (
    <form action={action} className="space-y-4 rounded-xl border border-line bg-white p-4 sm:p-5">
      <input type="hidden" name="count" value={rows.length} />
      {prefill ? <input type="hidden" name="sourcePromoId" value={prefill.sourcePromoId} /> : null}
      <div>
        <h2 className="font-semibold">New comparison</h2>
        <p className="mt-0.5 text-sm text-muted">Two to five versions of the copy for the same product: leads, headlines or whole drafts.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-4">
        <div className="sm:col-span-4">
          <Label htmlFor="lab-title">Name</Label>
          <Input id="lab-title" name="title" maxLength={160} defaultValue={prefill?.title ?? ""} placeholder="TPU leads, December" />
        </div>
        <div>
          <Label htmlFor="lab-product">Product code</Label>
          <Input id="lab-product" name="product" maxLength={3} defaultValue={prefill?.product ?? ""} placeholder="TPU" className="uppercase" />
        </div>
        <div>
          <Label htmlFor="lab-bucket">Front-end or back-end</Label>
          <select id="lab-bucket" name="bucket" required defaultValue={prefill?.bucket ?? ""} className="pc-control mt-1 w-full">
            <option value="" disabled>
              Choose…
            </option>
            <option value="front_end">Front-end</option>
            <option value="back_end">Back-end</option>
          </select>
        </div>
        <div>
          <Label htmlFor="lab-month">Planned mail month</Label>
          <Input id="lab-month" name="mailMonth" type="month" defaultValue={prefill?.mailMonth ?? ""} />
        </div>
      </div>

      <ol className="space-y-3">
        {rows.map((row, i) => (
          <li key={row.id} className="rounded-lg border border-line p-3">
            <div className="flex flex-wrap items-end gap-2">
              <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#eef2ff] text-sm font-bold text-[#1e3a8a]" aria-hidden>
                {VARIANT_KEYS[i]}
              </span>
              <div className="min-w-0 flex-1">
                <Label htmlFor={`label_${i}`}>Variant {VARIANT_KEYS[i]} label</Label>
                <Input id={`label_${i}`} name={`label_${i}`} maxLength={120} value={row.label} onChange={(e) => update(row.id, { label: e.target.value })} placeholder='"The 3:58 trade"' />
              </div>
              {row.mode !== "version" ? (
                <div className="flex gap-1 text-xs font-semibold" role="group" aria-label={`How to add variant ${VARIANT_KEYS[i]}`}>
                  {(["paste", "file"] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      aria-pressed={row.mode === m}
                      onClick={() => update(row.id, { mode: m })}
                      className={`min-h-9 rounded-full border px-3 ${row.mode === m ? "border-accent bg-[#dbe7ff] text-[#1e3a8a]" : "border-line text-muted hover:text-ink"}`}
                    >
                      {m === "file" ? "Upload" : "Paste"}
                    </button>
                  ))}
                </div>
              ) : null}
              {rows.length > MIN_VARIANTS ? (
                <button type="button" onClick={() => setRows((all) => all.filter((r) => r.id !== row.id))} className="min-h-9 px-2 text-sm text-[#b42318] hover:underline">
                  Remove
                </button>
              ) : null}
            </div>
            <div className="mt-2">
              {row.mode === "version" ? (
                <>
                  <input type="hidden" name={`versionId_${i}`} value={row.versionId} />
                  <input type="hidden" name={`promoId_${i}`} value={row.promoId} />
                  <p className="text-sm text-muted">From this promo&apos;s versions{row.words ? ` · ${row.words.toLocaleString("en-US")} words` : ""}.</p>
                </>
              ) : row.mode === "file" ? (
                <>
                  <input name={`file_${i}`} type="file" multiple accept={ACCEPT} required aria-label={`Variant ${VARIANT_KEYS[i]} file`} className="pc-control w-full text-sm" />
                  <p className="mt-1 text-xs text-muted">Word, PDF, scanned PDF, or several page images or screenshots.</p>
                </>
              ) : (
                <Textarea name={`text_${i}`} rows={5} required aria-label={`Variant ${VARIANT_KEYS[i]} copy`} placeholder="Paste this variant's copy (at least the whole lead)" />
              )}
            </div>
          </li>
        ))}
      </ol>
      {rows.length < MAX_VARIANTS ? (
        <button
          type="button"
          onClick={() => {
            setRows((all) => [...all, { id: nextId, mode: "paste", label: "" }]);
            setNextId((n) => n + 1);
          }}
          className="min-h-9 text-sm font-semibold text-accent hover:underline"
        >
          + Add a variant
        </button>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
        <p className="text-xs text-muted">Each variant gets a lead reading and a second reading, then two head-to-head rankings. About 2 to 5 minutes.</p>
        <Button type="submit">Compare variants</Button>
      </div>
    </form>
  );
}
