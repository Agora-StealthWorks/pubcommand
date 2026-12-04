"use client";

import { Button } from "@pubcommand/ui";
import { useActionState } from "react";
import { CopyLink } from "../copy-link";
import type { FeedLinkState } from "./actions";

type Action = (previous: FeedLinkState, formData: FormData) => Promise<FeedLinkState>;

/** The new link, shown once, with the ways to add it. */
function NewLink({ state }: { state: Extract<FeedLinkState, { ok: true }> }) {
  return (
    <div className="space-y-2 rounded-md border border-[#abefc6] bg-[#ecfdf3] p-3 text-sm" role="status">
      <p className="font-semibold text-[#067647]">Your link is ready. Copy it now: for your safety it is shown only once.</p>
      <CopyLink label={state.allBrands ? "Subscribe link (all brands)" : "Subscribe link (this brand)"} url={state.url} />
      <div className="flex flex-wrap gap-2">
        <a href={state.webcal} className="inline-flex min-h-11 items-center rounded-md border border-line bg-white px-3 text-sm font-semibold hover:bg-canvas">
          Open in Apple Calendar or Outlook
        </a>
        <a
          href={`https://calendar.google.com/calendar/r?cid=${encodeURIComponent(state.webcal)}`}
          target="_blank"
          rel="noreferrer"
          className="inline-flex min-h-11 items-center rounded-md border border-line bg-white px-3 text-sm font-semibold hover:bg-canvas"
        >
          Add to Google Calendar
        </a>
      </div>
    </div>
  );
}

/** Make a subscribe link for this brand or every brand. */
export function FeedLinkForm({ action, brandName }: { action: Action; brandName: string }) {
  const [state, formAction, pending] = useActionState(action, null);
  return (
    <div className="space-y-3">
      {state?.ok ? <NewLink state={state} /> : null}
      {state && !state.ok ? <p className="rounded-md border border-[#fecdca] bg-[#fef3f2] px-3 py-2 text-sm text-[#912018]">{state.error}</p> : null}
      <form action={formAction} className="flex flex-wrap items-center gap-3">
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="radio" name="scope" value="this" defaultChecked /> {brandName}
        </label>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="radio" name="scope" value="all" /> All brands I can see
        </label>
        <Button type="submit" disabled={pending}>
          {pending ? "Making the link…" : "Make a subscribe link"}
        </Button>
      </form>
    </div>
  );
}

/** "Make a new link" for an existing one: the old link stops working, the new one is shown once. */
export function RegenerateLinkForm({ action, tokenId }: { action: Action; tokenId: string }) {
  const [state, formAction, pending] = useActionState(action, null);
  return (
    <div className="space-y-2">
      <form action={formAction}>
        <input type="hidden" name="tokenId" value={tokenId} />
        <Button type="submit" variant="secondary" size="sm" disabled={pending}>
          {pending ? "Making…" : "Make a new link"}
        </Button>
      </form>
      {state?.ok ? <NewLink state={state} /> : null}
      {state && !state.ok ? <p className="text-sm text-[#912018]">{state.error}</p> : null}
    </div>
  );
}
