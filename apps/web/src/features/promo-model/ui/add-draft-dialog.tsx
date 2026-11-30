"use client";

import { Button, Input, Label, Textarea } from "@pubcommand/ui";
import { useRef, useState } from "react";
import type { PromoFormAction } from "./data";

type Next = "score" | "lab" | "save";

const ACCEPT = ".doc,.docx,.pdf,.txt,image/png,image/jpeg,image/webp,image/heic";

/**
 * "+ Add new draft": uploads or pastes a draft as a new version of this promo (never a new promo),
 * then scores it, opens it in Copy lab, or just saves it. Posts to the addDraft server action.
 */
export function AddDraftDialog({
  promoId,
  promoTitle,
  action,
  canScore,
  defaultMailMonth,
  triggerClassName,
}: {
  promoId: string;
  promoTitle: string;
  action: PromoFormAction;
  canScore: boolean;
  /**
   * Kept for callers; Copy lab is always available now. After saving, the draft opens in a new Copy lab comparison
   * with the promo's current version (`copyLabNewHref(promoId, draftVersionId)`, done by the addDraft action).
   */
  copyLabHref?: string | null;
  /** YYYY-MM. */
  defaultMailMonth?: string | null;
  triggerClassName?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [mode, setMode] = useState<"file" | "paste">("file");
  const [next, setNext] = useState<Next>(canScore ? "score" : "save");
  const choices: { id: Next; title: string; body: string; disabled?: boolean; note?: string }[] = [
    {
      id: "score",
      title: "Score it and compare with the current version",
      body: "Breakdown, copy factors, a frozen prediction and a head-to-head against the current version and past promos for this product.",
      disabled: !canScore,
      note: canScore ? undefined : "Not configured",
    },
    { id: "lab", title: "Open in Copy lab with other drafts", body: 'Rank it against the current version and other drafts; "too close to call" when the judges disagree. Opens Copy lab with both filled in.' },
    { id: "save", title: "Just save the draft", body: "No scoring yet." },
  ];
  return (
    <>
      <button type="button" onClick={() => ref.current?.showModal()} className={triggerClassName ?? "inline-flex min-h-11 items-center rounded-md border border-accent bg-accent px-3.5 text-sm font-semibold text-white hover:bg-[#1e40af]"}>
        + Add new draft
      </button>
      <dialog
        ref={ref}
        aria-label={`Add a new draft to ${promoTitle}`}
        onClick={(event) => {
          if (event.target === ref.current) ref.current?.close();
        }}
        className="m-auto w-[calc(100vw-2rem)] max-w-xl rounded-xl border border-line bg-white p-0 text-left text-ink shadow-xl backdrop:bg-black/40"
      >
        <form action={action} className="max-h-[85vh] space-y-4 overflow-y-auto p-4 sm:p-5">
          <input type="hidden" name="promoId" value={promoId} />
          <input type="hidden" name="next" value={next} />
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="pc-break text-lg font-semibold">Add a new draft to {promoTitle}</h3>
              <p className="mt-0.5 text-sm text-muted">It&apos;s saved as a new version of this promo, never a separate promo.</p>
            </div>
            <button type="button" onClick={() => ref.current?.close()} aria-label="Close" className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-lg hover:bg-canvas">
              ×
            </button>
          </div>

          <div>
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor={mode === "file" ? "draft-file" : "draft-text"}>Draft</Label>
              <div className="flex gap-1 text-xs font-semibold" role="group" aria-label="How to add the draft">
                {(["file", "paste"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={mode === m}
                    onClick={() => setMode(m)}
                    className={`min-h-9 rounded-full border px-3 ${mode === m ? "border-accent bg-[#dbe7ff] text-[#1e3a8a]" : "border-line text-muted hover:text-ink"}`}
                  >
                    {m === "file" ? "Upload" : "Paste"}
                  </button>
                ))}
              </div>
            </div>
            {mode === "file" ? (
              <>
                <input id="draft-file" name="file" type="file" multiple accept={ACCEPT} required className="pc-control mt-1 w-full text-sm" />
                <p className="mt-1 text-xs text-muted">Word, PDF, scanned PDF, page images or screenshots. Choose several images for a multi-page draft.</p>
              </>
            ) : (
              <Textarea id="draft-text" name="text" rows={6} required placeholder="Paste the draft's copy" className="mt-1" />
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <Label htmlFor="draft-label">Label</Label>
              <Input id="draft-label" name="label" required maxLength={120} placeholder='Alt lead "Pre-IPO pass"' />
            </div>
            <div>
              <Label htmlFor="draft-changed">What changed</Label>
              <Input id="draft-changed" name="whatChanged" maxLength={200} placeholder="Lead + headline" />
            </div>
            <div>
              <Label htmlFor="draft-month">Planned mail month</Label>
              <Input id="draft-month" name="mailMonth" type="month" defaultValue={defaultMailMonth ?? ""} />
            </div>
          </div>

          <fieldset className="space-y-2">
            <legend className="sr-only">Then</legend>
            {choices.map((c) => (
              <label
                key={c.id}
                className={`block rounded-lg border px-3 py-2.5 text-sm ${c.disabled ? "cursor-not-allowed border-line opacity-60" : "cursor-pointer"} ${next === c.id ? "border-accent bg-[#eef3ff]" : "border-line bg-white"}`}
              >
                <span className="flex items-start gap-2">
                  <input type="radio" name="nextChoice" value={c.id} checked={next === c.id} disabled={c.disabled} onChange={() => setNext(c.id)} className="mt-1 h-4 w-4 shrink-0" />
                  <span>
                    <span className="font-semibold">{c.title}</span>
                    {c.note ? <span className="ml-2 rounded-full bg-canvas px-2 py-0.5 text-xs font-semibold text-muted">{c.note}</span> : null}
                    <span className="mt-0.5 block text-muted">{c.body}</span>
                  </span>
                </span>
              </label>
            ))}
          </fieldset>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
            <p className="text-xs text-muted">{next === "score" ? "About 150k tokens · about 3 minutes" : next === "lab" ? "Scored in Copy lab with the other drafts" : "No tokens used"}</p>
            <div className="flex gap-2">
              <Button type="button" variant="secondary" onClick={() => ref.current?.close()}>
                Cancel
              </Button>
              <Button type="submit">Add draft</Button>
            </div>
          </div>
        </form>
      </dialog>
    </>
  );
}
