"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

/** The width a Mini-Blog page is laid out at on a computer (the 680px column and its padding) and on a phone. */
export const SITE_WIDTH = { desktop: 712, phone: 375 } as const;
type Device = keyof typeof SITE_WIDTH;

/**
 * A preview drawn at the public page's real width and scaled down to fit the panel, so line
 * breaks, image sizes and text wrapping match the live site. "Phone" lays it out at phone
 * width: the page's phone rules have a container-query twin, and this box is the container
 * (only here: on the live page a container would also change how fixed-position ad units sit).
 */
export function SitePreview({ children, label = "Preview", maxHeight }: { children: ReactNode; label?: string; maxHeight?: string }) {
  const [device, setDevice] = useState<Device>("desktop");
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ scale: 1, height: 0 });
  const width = SITE_WIDTH[device];

  // Layout effect: measured before the first paint, so the page never flashes unscaled.
  useLayoutEffect(() => {
    const measure = () => {
      const available = outer.current?.clientWidth ?? width;
      const scale = Math.min(1, available / width);
      setBox({ scale, height: (inner.current?.offsetHeight ?? 0) * scale });
    };
    measure();
    const observer = new ResizeObserver(measure);
    if (outer.current) observer.observe(outer.current);
    if (inner.current) observer.observe(inner.current);
    return () => observer.disconnect();
  }, [width]);

  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted">{label}</p>
        <div className="inline-flex rounded-md border border-line bg-white p-0.5 text-xs font-semibold" role="radiogroup" aria-label="Preview size">
          {(["desktop", "phone"] as const).map((value) => (
            <button key={value} type="button" role="radio" aria-checked={device === value} onClick={() => setDevice(value)} className={`rounded px-2 py-1 ${device === value ? "bg-accent text-white" : "text-muted hover:text-ink"}`}>
              {value === "desktop" ? "Computer" : "Phone"}
            </button>
          ))}
        </div>
      </div>
      {/* A stable scrollbar gutter: the width does not change when the scrollbar appears, so scaling cannot loop. */}
      <div className="overflow-auto rounded-xl border border-line bg-canvas shadow-sm" style={{ scrollbarGutter: "stable", ...(maxHeight ? { maxHeight } : {}) }}>
        <div ref={outer} className="w-full">
          <div style={{ height: box.height || undefined, overflow: "hidden" }}>
            <div ref={inner} style={{ width, containerType: "inline-size", transform: `scale(${box.scale})`, transformOrigin: "top left", margin: device === "phone" && box.scale === 1 ? "0 auto" : undefined }}>
              {children}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
