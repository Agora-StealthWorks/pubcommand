"use client";

import { Button } from "@pubcommand/ui";
import { useActionState, useState, type ReactNode } from "react";
import { CopyLink } from "../copy-link";
import type { FeedLinkState } from "./actions";

type Action = (previous: FeedLinkState, formData: FormData) => Promise<FeedLinkState>;

const LINK_BUTTON = "inline-flex min-h-11 items-center rounded-md border border-line bg-white px-3 text-sm font-semibold hover:bg-canvas";

/** The new link, shown once, with the ways to add it. */
function NewLink({ state }: { state: Extract<FeedLinkState, { ok: true }> }) {
  return (
    <div className="w-full space-y-2 rounded-md border border-[#abefc6] bg-[#ecfdf3] p-3 text-sm" role="status">
      <p className="font-semibold text-[#067647]">
        {state.replaced ? "Your new link is ready; the old one no longer works. " : "Your link is ready. "}Copy it now: for your safety it is shown only once.
      </p>
      <CopyLink label={state.allBrands ? "Subscribe link (all brands)" : "Subscribe link (this brand)"} url={state.url} />
      <div className="flex flex-wrap gap-2">
        <a href={state.webcal} className={LINK_BUTTON}>
          Open in Apple Calendar or Outlook
        </a>
        <a href={state.google} target="_blank" rel="noreferrer" className={LINK_BUTTON}>
          Add to Google Calendar
        </a>
      </div>
    </div>
  );
}

function Problem({ state }: { state: FeedLinkState }) {
  return state && !state.ok ? <p className="rounded-md border border-[#fecdca] bg-[#fef3f2] px-3 py-2 text-sm text-[#912018]">{state.error}</p> : null;
}

/**
 * Make a subscribe link on the spot. One brand visible: no choice. Otherwise the current brand, with "All brands"
 * behind a small "Change" link. When the person already has a link for that choice the button says
 * "Make a new link" (the old one stops working).
 */
export function FeedLinkForm({ action, brandName, brandCount, hasThis, hasAll }: { action: Action; brandName: string; brandCount: number; hasThis: boolean; hasAll: boolean }) {
  const [state, formAction, pending] = useActionState(action, null);
  const [changing, setChanging] = useState(false);
  const [scope, setScope] = useState<"this" | "all">("this");
  const exists = scope === "all" ? hasAll : hasThis;
  return (
    <div className="space-y-3">
      {state?.ok ? <NewLink state={state} /> : null}
      <Problem state={state} />
      {state?.ok ? null : (
        <form action={formAction} className="space-y-2">
          <input type="hidden" name="scope" value={scope} />
          {brandCount > 1 ? (
            changing ? (
              <div className="flex flex-wrap gap-x-4">
                <label className="flex min-h-11 items-center gap-2 text-sm">
                  <input type="radio" checked={scope === "this"} onChange={() => setScope("this")} /> {brandName}
                </label>
                <label className="flex min-h-11 items-center gap-2 text-sm">
                  <input type="radio" checked={scope === "all"} onChange={() => setScope("all")} /> All brands I can see ({brandCount})
                </label>
              </div>
            ) : (
              <p className="text-sm">
                For <span className="font-semibold">{brandName}</span>{" "}
                <button type="button" className="min-h-11 text-sm font-semibold text-accent underline-offset-2 hover:underline" onClick={() => setChanging(true)}>
                  Change
                </button>
              </p>
            )
          ) : null}
          {exists ? <p className="text-xs text-muted">You already have a link for this. A new one replaces it: the old link stops working.</p> : null}
          <Button type="submit" disabled={pending} className="w-full sm:w-auto">
            {pending ? "Making the link…" : exists ? "Make a new link" : "Make a subscribe link"}
          </Button>
        </form>
      )}
    </div>
  );
}

/**
 * One of the person's links: its details and buttons on one row, and a remade link full width under the row.
 */
export function FeedLinkRow({ action, tokenId, children, actions }: { action: Action; tokenId: string; children: ReactNode; actions: ReactNode }) {
  const [state, formAction, pending] = useActionState(action, null);
  return (
    <li className="space-y-2 p-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 text-sm">{children}</div>
        <div className="flex flex-wrap items-start gap-2">
          <form action={formAction}>
            <input type="hidden" name="tokenId" value={tokenId} />
            <Button type="submit" variant="secondary" size="sm" disabled={pending}>
              {pending ? "Making…" : "Make a new link"}
            </Button>
          </form>
          {actions}
        </div>
      </div>
      {state?.ok ? <NewLink state={state} /> : null}
      <Problem state={state} />
    </li>
  );
}
