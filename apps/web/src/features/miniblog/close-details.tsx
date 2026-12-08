"use client";

/** A "Cancel" button that closes the <details> it sits in (a confirm pop-over). */
export function CloseDetailsButton({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <button type="button" className={className} onClick={(event) => event.currentTarget.closest("details")?.removeAttribute("open")}>
      {children}
    </button>
  );
}
