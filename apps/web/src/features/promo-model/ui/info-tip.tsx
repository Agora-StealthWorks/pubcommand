"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";

/**
 * A small ⓘ button with a plain-language explanation. Opens on hover and keyboard focus (desktop) and toggles on tap
 * (mobile); Escape or a tap elsewhere closes it. The text is also the button's accessible description. The popover is
 * shifted left when it would run off the right edge of the screen (an ⓘ near the right on a phone).
 */
export function InfoTip({ label, text }: { label: string; text: string }) {
  const [open, setOpen] = useState(false);
  const [hover, setHover] = useState(false);
  const id = useId();
  const ref = useRef<HTMLSpanElement>(null);
  const tip = useRef<HTMLSpanElement>(null);
  const [shift, setShift] = useState(0);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [open]);

  const shown = open || hover;
  useLayoutEffect(() => {
    if (!shown || !tip.current) return setShift(0);
    const rect = tip.current.getBoundingClientRect();
    const overflow = rect.right - rect.left + (ref.current?.getBoundingClientRect().left ?? 0) - (window.innerWidth - 16);
    setShift(overflow > 0 ? overflow : 0);
  }, [shown]);
  return (
    <span ref={ref} className="relative inline-flex align-middle" onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      <button
        type="button"
        aria-label={`About ${label}`}
        aria-expanded={open}
        aria-describedby={id}
        onClick={() => setOpen((v) => !v)}
        onFocus={() => setHover(true)}
        onBlur={() => setHover(false)}
        className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-sm leading-none text-muted hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
      >
        <span aria-hidden="true">ⓘ</span>
      </button>
      <span
        id={id}
        ref={tip}
        role="tooltip"
        style={shift ? { transform: `translateX(-${Math.round(shift)}px)` } : undefined}
        className={`absolute left-0 top-full z-20 mt-1 w-72 max-w-[calc(100vw-2rem)] rounded-md border border-line bg-white p-3 text-xs font-normal leading-relaxed text-ink shadow-lg ${shown ? "block" : "hidden"}`}
      >
        {text}
      </span>
    </span>
  );
}
