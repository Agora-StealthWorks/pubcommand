"use client";

import { useEffect, useRef, type ReactNode } from "react";

/** Whether a section starts open: open on the first visit (or when storage cannot be read), closed afterwards. Pure. */
export function startsOpen(read: () => string | null): boolean {
  try {
    return read() === null;
  } catch {
    return true;
  }
}

/**
 * A <details> that is open on a person's first visit and closed on later ones (remembered in this browser's
 * localStorage under `storageKey`). Rendered open on the server; closed after loading when seen before. If storage
 * cannot be read or written (private window, blocked site data) it simply stays open.
 */
export function RememberOpen({ storageKey, className, children }: { storageKey: string; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const open = startsOpen(() => window.localStorage.getItem(storageKey));
    if (!open && ref.current) ref.current.open = false;
    try {
      window.localStorage.setItem(storageKey, "1");
    } catch {
      // Storage blocked: the section keeps opening, which is the safe default.
    }
  }, [storageKey]);
  return (
    <details ref={ref} open className={className}>
      {children}
    </details>
  );
}
