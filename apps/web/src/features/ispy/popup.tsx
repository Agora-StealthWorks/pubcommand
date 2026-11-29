"use client";

import { useRef, type ReactNode } from "react";

/**
 * A button that opens its content in a dialog. The content is server-rendered (forms posting
 * to server actions), so a save reloads the page as usual and the dialog closes with it.
 */
export function Popup({ label, title, children, className, wide }: { label: ReactNode; title: string; children: ReactNode; className?: string; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button type="button" onClick={() => ref.current?.showModal()} className={className ?? "inline-flex min-h-9 items-center rounded-md border border-line bg-white px-3 text-sm font-semibold hover:bg-canvas"}>
        {label}
      </button>
      <dialog
        ref={ref}
        aria-label={title}
        onClick={(event) => {
          if (event.target === ref.current) ref.current?.close();
        }}
        className={`m-auto w-[calc(100vw-2rem)] ${wide ? "max-w-4xl" : "max-w-xl"} rounded-xl border border-line bg-white p-0 text-left text-ink shadow-xl backdrop:bg-black/40`}
      >
        <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
          <h3 className="text-base font-semibold">{title}</h3>
          <button type="button" onClick={() => ref.current?.close()} aria-label="Close" className="inline-flex h-9 w-9 items-center justify-center rounded-md text-lg hover:bg-canvas">
            ×
          </button>
        </div>
        <div className="max-h-[75vh] overflow-y-auto p-4">{children}</div>
      </dialog>
    </>
  );
}
