"use client";

import { Button, Input, Label } from "@pubcommand/ui";
import { useRouter } from "next/navigation";
import { useActionState, useEffect } from "react";
import type { BotState } from "./actions";
import { CopyButton } from "./link-builder";

/**
 * Live Rooms → Bots → Add a bot. The new key comes back from the action and is shown here once:
 * it is never put in a link, a log or an audit row. The list above refreshes after a bot is made.
 */
export function BotCreator({ action }: { action: (previous: BotState, formData: FormData) => Promise<BotState> }) {
  const [state, formAction, pending] = useActionState(action, null);
  const router = useRouter();
  const made = state?.ok ? state.key : null;
  useEffect(() => {
    if (made) router.refresh();
  }, [made, router]);
  return (
    <div className="space-y-3">
      {state?.ok ? (
        <div className="rounded-md border border-[#abefc6] bg-[#ecfdf3] p-3 text-sm text-[#067647]" role="status">
          <p className="font-semibold">Bot &quot;{state.name}&quot; added. Copy its key now: it is not shown again.</p>
          <div className="mt-2 flex min-w-0 items-center gap-2">
            <input readOnly value={state.key} aria-label="Bot key" className="pc-control min-w-0 flex-1 font-mono text-xs text-ink" onFocus={(e) => e.currentTarget.select()} />
            <CopyButton value={state.key} />
          </div>
          {state.agents === "saved" ? <p className="mt-2">Saved for AI agents too (see &quot;Use with AI agents&quot; below).</p> : null}
          {state.agents === "failed" ? <p className="mt-2 text-[#912018]">The key could not be saved for AI agents. Paste it under &quot;Use with AI agents&quot; below.</p> : null}
        </div>
      ) : null}
      {state && !state.ok ? <p className="rounded-md border border-[#fecdca] bg-[#fef3f2] px-3 py-2 text-sm text-[#912018]">{state.error}</p> : null}
      <form action={formAction} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="bot-name">Name</Label>
            <Input id="bot-name" name="name" required minLength={2} maxLength={40} placeholder="Market Close" />
            <p className="text-xs text-muted">Viewers see this name on its posts.</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bot-avatar">Picture (optional)</Label>
            <input id="bot-avatar" name="avatarFile" type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml" className="block w-full text-sm" />
            <p className="text-xs text-muted">PNG, JPG, WebP, GIF or SVG, up to 5 MB.</p>
          </div>
        </div>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" name="forAgents" className="h-4 w-4" />
          Use with AI agents (saves its key here, encrypted, so this brand&apos;s AI agents can read and post as it)
        </label>
        <Button type="submit" disabled={pending}>
          {pending ? "Adding…" : "Add bot"}
        </Button>
      </form>
    </div>
  );
}
