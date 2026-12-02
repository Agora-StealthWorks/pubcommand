"use client";

import { useEffect, useRef, useState } from "react";
import { MENU_NAME_MAX } from "@/features/navigation/menu-layout";

/**
 * A menu name with a small pencil next to it (Console → Apps → Menu & icons). The pencil turns the
 * name into a text box: Enter or clicking away keeps the new name, Esc cancels. An empty name goes
 * back to `placeholder` (the built-in name). Nothing is saved until the page's Save button.
 */
export function RenameName({
  value,
  placeholder,
  onChange,
  label,
  className = "text-sm font-medium",
}: {
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
  /** What is being renamed, for screen readers ("Promos", "the Copy & Promos section"). */
  label: string;
  className?: string;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (editing) input.current?.select();
  }, [editing]);

  if (editing) {
    const commit = () => {
      onChange(draft.replace(/\s+/g, " ").trim() || placeholder);
      setEditing(false);
    };
    return (
      <input
        ref={input}
        value={draft}
        maxLength={MENU_NAME_MAX}
        placeholder={placeholder}
        aria-label={`New name for ${label}`}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            commit();
          } else if (event.key === "Escape") {
            setDraft(value);
            setEditing(false);
          }
        }}
        className={`pc-control h-9 min-h-9 w-full max-w-xs ${className}`}
      />
    );
  }
  return (
    <span className="flex min-w-0 items-center gap-1">
      <span className={`min-w-0 truncate ${className}`}>{value}</span>
      {value !== placeholder ? <span className="hidden shrink-0 truncate text-xs text-muted sm:inline">({placeholder})</span> : null}
      <button
        type="button"
        onClick={() => {
          setDraft(value);
          setEditing(true);
        }}
        aria-label={`Rename ${label}`}
        title="Rename"
        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted hover:bg-canvas hover:text-ink"
      >
        <svg aria-hidden viewBox="0 0 20 20" className="h-4 w-4" fill="currentColor">
          <path d="M13.6 2.6a2 2 0 0 1 2.8 0l1 1a2 2 0 0 1 0 2.8l-9.5 9.5-3.9 1a.6.6 0 0 1-.7-.7l1-3.9 9.3-9.7Zm1.4 1.4-1 1 1 1 1-1-1-1Zm-2.4 2.4-7.6 7.7-.5 1.8 1.8-.5 7.7-7.6-1.4-1.4Z" />
        </svg>
      </button>
    </span>
  );
}
