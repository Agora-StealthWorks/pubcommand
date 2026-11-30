"use client";

import { useState, useTransition } from "react";
import { rateBrainChatAnswer } from "./actions";

/** Under each finished answer: Copy, Helpful, Not right (with a note on what is right). */
export function AnswerTools({ messageId, markdown, initial }: { messageId: string; markdown: string; initial: { value: number | null; note: string | null } }) {
  const [value, setValue] = useState<number | null>(initial.value);
  const [note, setNote] = useState(initial.note ?? "");
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const rate = (next: 1 | -1 | 0, text?: string) =>
    start(async () => {
      const result = await rateBrainChatAnswer({ messageId, value: next, note: text });
      if (!result.ok) return setMessage(result.error ?? "Could not save that.");
      setValue(next === 0 ? null : next);
      setOpen(false);
      setMessage(next === 1 ? "Thanks. BrainChat learns from this." : next === -1 ? "Thanks. BrainChat will learn the correction tonight." : null);
    });
  const button = "rounded-md px-2 py-1 text-xs text-muted hover:bg-canvas hover:text-ink disabled:opacity-50";
  return (
    <div className="mt-2 border-t border-line pt-2">
      <div className="flex flex-wrap items-center gap-1">
        <button
          type="button"
          className={button}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(markdown);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            } catch {
              setMessage("Copy is not allowed in this browser.");
            }
          }}
        >
          {copied ? "Copied" : "Copy"}
        </button>
        <button type="button" disabled={pending} aria-pressed={value === 1} className={`${button} ${value === 1 ? "bg-canvas font-semibold text-ink" : ""}`} onClick={() => rate(value === 1 ? 0 : 1)}>
          👍 Helpful
        </button>
        <button type="button" disabled={pending} aria-pressed={value === -1} className={`${button} ${value === -1 ? "bg-canvas font-semibold text-ink" : ""}`} onClick={() => setOpen((o) => !o)}>
          👎 Not right
        </button>
        {message ? <span className="ml-1 text-xs text-muted">{message}</span> : null}
      </div>
      {open ? (
        <form
          className="mt-2 space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            rate(-1, note);
          }}
        >
          <label className="block text-xs font-medium text-ink" htmlFor={`fix-${messageId}`}>
            What was wrong, and what is right? (optional)
          </label>
          <textarea id={`fix-${messageId}`} value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={4000} className="w-full rounded-md border border-line px-2 py-1.5 text-sm" placeholder="e.g. Nate Bear closed NVDA in March, not April." />
          <div className="flex gap-2">
            <button type="submit" disabled={pending} className="rounded-md bg-accent px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">
              Save
            </button>
            <button type="button" className={button} onClick={() => setOpen(false)}>
              Cancel
            </button>
          </div>
        </form>
      ) : null}
    </div>
  );
}
