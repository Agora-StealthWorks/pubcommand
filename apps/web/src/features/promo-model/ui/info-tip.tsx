"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

const GAP = 6;
const MARGIN = 8;
const WIDTH = 288;

/**
 * Where the popover goes (fixed, in viewport pixels): below the trigger, or above it when there is no room below;
 * moved sideways to stay inside the screen. Pure.
 */
export function placeTip(
  trigger: { top: number; bottom: number; left: number },
  tip: { width: number; height: number },
  viewport: { width: number; height: number },
): { top: number; left: number } {
  const left = Math.max(MARGIN, Math.min(trigger.left, viewport.width - tip.width - MARGIN));
  const below = trigger.bottom + GAP;
  const above = trigger.top - GAP - tip.height;
  const top = below + tip.height <= viewport.height - MARGIN || above < MARGIN ? below : above;
  return { top: Math.max(MARGIN, top), left };
}

/**
 * A small ⓘ button with a plain-language explanation. Opens on hover and keyboard focus (desktop) and toggles on tap
 * (mobile); Escape or a tap elsewhere closes it. The text is also the button's accessible description. The popover is
 * rendered at the end of the page (a portal, `position: fixed`) and placed from the button's position, so a table's
 * scroll box can never cut it off; it stays inside the screen and follows the button when the page scrolls.
 */
export function InfoTip({ label, text }: { label: string; text: string }) {
  const [open, setOpen] = useState(false);
  const [hover, setHover] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const id = useId();
  const ref = useRef<HTMLSpanElement>(null);
  const tip = useRef<HTMLSpanElement>(null);
  const leave = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => setMounted(true), []);

  const shown = open || hover;

  // Escape closes the tip however it was opened (click, focus or hover).
  useEffect(() => {
    if (!shown) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (leave.current) clearTimeout(leave.current);
      setOpen(false);
      setHover(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [shown]);

  // A click outside closes a tip opened by click.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!ref.current?.contains(t) && !tip.current?.contains(t)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);
  const place = useCallback(() => {
    if (!ref.current || !tip.current) return;
    const r = ref.current.getBoundingClientRect();
    const t = tip.current.getBoundingClientRect();
    setPos(placeTip(r, { width: t.width, height: t.height }, { width: window.innerWidth, height: window.innerHeight }));
  }, []);

  useLayoutEffect(() => {
    if (!shown) return setPos(null);
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [shown, place]);

  // Hover: a short delay lets the pointer move from the button onto the popover (to select text) without closing it.
  const enter = () => {
    if (leave.current) clearTimeout(leave.current);
    setHover(true);
  };
  const exit = () => {
    leave.current = setTimeout(() => setHover(false), 120);
  };
  useEffect(() => () => void (leave.current && clearTimeout(leave.current)), []);

  return (
    <span ref={ref} className="inline-flex align-middle" onMouseEnter={enter} onMouseLeave={exit}>
      <button
        type="button"
        aria-label={`About ${label}`}
        aria-expanded={open}
        aria-describedby={id}
        onClick={() => setOpen((v) => !v)}
        onFocus={() => setHover(true)}
        onBlur={() => setHover(false)}
        className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-sm font-normal leading-none text-muted hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
      >
        <span aria-hidden="true">ⓘ</span>
      </button>
      {mounted
        ? createPortal(
            <span
              id={id}
              ref={tip}
              role="tooltip"
              onMouseEnter={enter}
              onMouseLeave={exit}
              style={{ position: "fixed", top: pos?.top ?? 0, left: pos?.left ?? 0, width: `min(${WIDTH}px, calc(100vw - ${MARGIN * 2}px))`, visibility: shown && pos ? "visible" : "hidden" }}
              className={`z-50 whitespace-normal rounded-md border border-line bg-white p-3 text-left text-xs font-normal normal-case leading-relaxed tracking-normal text-ink shadow-lg ${shown ? "block" : "hidden"}`}
            >
              {text}
            </span>,
            document.body,
          )
        : null}
    </span>
  );
}
