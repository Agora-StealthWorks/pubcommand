"use client";

import { useEffect, useRef, useState } from "react";
import { themePreviewBody, themePreviewUrl } from "../../../../../modules/rooms/rooms";

const WIDTHS = { desktop: 1280, phone: 390 } as const;
const FRAME_HEIGHT = { desktop: 820, phone: 760 } as const;
type Width = keyof typeof WIDTHS;

/**
 * The live theme preview: Webinar Rooms' sample room (/preview/theme) in a frame, showing the saved
 * theme with the editor form's unsaved changes laid over it (?t=, base64url JSON). It re-reads the
 * form about 300 ms after the last change. The frame is drawn at a desktop or phone width and scaled
 * down to fit the column.
 */
export function ThemePreview({ formId, roomsOrigin, themeId }: { formId: string; roomsOrigin: string; themeId: string }) {
  const [src, setSrc] = useState(() => themePreviewUrl(roomsOrigin, themeId, {}));
  const [width, setWidth] = useState<Width>("desktop");
  const [box, setBox] = useState(0);
  const holder = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const form = document.getElementById(formId);
    if (!(form instanceof HTMLFormElement)) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = () => setSrc(themePreviewUrl(roomsOrigin, themeId, themePreviewBody(new FormData(form))));
    const onChange = (e: Event) => {
      const target = e.target as { form?: HTMLFormElement | null } | null;
      if (target?.form !== form) return;
      clearTimeout(timer);
      timer = setTimeout(read, 300);
    };
    read();
    document.addEventListener("input", onChange, true);
    document.addEventListener("change", onChange, true);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("input", onChange, true);
      document.removeEventListener("change", onChange, true);
    };
  }, [formId, roomsOrigin, themeId]);

  useEffect(() => {
    const el = holder.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setBox(el.clientWidth));
    observer.observe(el);
    setBox(el.clientWidth);
    return () => observer.disconnect();
  }, []);

  const frameWidth = WIDTHS[width];
  const scale = box ? Math.min(1, box / frameWidth) : 0;
  const frameHeight = FRAME_HEIGHT[width];
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-semibold">Live preview</h3>
        <div className="inline-flex rounded-md border border-line p-0.5" role="group" aria-label="Preview width">
          {(["desktop", "phone"] as const).map((w) => (
            <button
              key={w}
              type="button"
              aria-pressed={width === w}
              onClick={() => setWidth(w)}
              className={`min-h-9 rounded px-3 text-sm font-medium ${width === w ? "bg-accent text-white" : "text-muted hover:text-ink"}`}
            >
              {w === "desktop" ? "Desktop" : "Phone"}
            </button>
          ))}
        </div>
      </div>
      <div ref={holder} className="overflow-hidden rounded-xl border border-line bg-canvas" style={{ height: scale ? frameHeight * scale : frameHeight * 0.45 }}>
        {scale ? (
          <iframe
            title="Room preview"
            src={src}
            loading="lazy"
            sandbox="allow-same-origin allow-scripts"
            className="block origin-top-left border-0 bg-white"
            style={{
              width: frameWidth,
              height: frameHeight,
              transform: `scale(${scale})`,
              marginLeft: width === "phone" && box > frameWidth ? (box - frameWidth) / 2 : 0,
            }}
          />
        ) : null}
      </div>
      <p className="text-xs text-muted">A sample room with made-up video and chat. It updates as you type; new uploads show after you save.</p>
    </div>
  );
}
