"use client";

import { useEffect, useMemo, useRef, useState } from "react";

/**
 * A live preview of an ad zone's code in the admin screens. The code runs in a
 * sandboxed iframe with no access to PubCommand (no same-origin, so no cookies,
 * storage or page), which is what makes it safe to run network scripts here.
 * The frame reports its height so the ad is shown at its real size.
 *
 * Some networks only fill ads on the domain they approved: then the preview
 * stays empty here and works on the public page. The note says so.
 */
export function AdPreviewFrame({ code, title, minHeight = 90, maxHeight = 1200 }: { code: string; title: string; minHeight?: number; maxHeight?: number }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(minHeight);
  // Loading the code asks the network for a real impression from an unapproved page, which ad
  // networks can count as invalid traffic: only load it when someone asks.
  const [live, setLive] = useState(false);
  const token = useMemo(() => Math.random().toString(36).slice(2), []);
  const doc = useMemo(
    () => `<!doctype html><html><head><meta charset="utf-8"><base target="_blank"><style>html,body{margin:0;padding:0;font-family:system-ui,sans-serif;text-align:center}body{display:flex;justify-content:center}</style></head><body>${code}<script>(function(){function send(){parent.postMessage({mbAdPreview:${JSON.stringify(token)},h:document.documentElement.scrollHeight},"*")}addEventListener("load",send);if(window.ResizeObserver)new ResizeObserver(send).observe(document.documentElement);setInterval(send,1500)})()</script></body></html>`,
    [code, token],
  );
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow) return;
      const data = event.data as { mbAdPreview?: string; h?: number } | null;
      if (data?.mbAdPreview !== token || typeof data.h !== "number") return;
      setHeight(Math.max(minHeight, Math.min(maxHeight, Math.round(data.h))));
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [token, minHeight, maxHeight]);
  if (!live)
    return (
      <div className="flex min-h-[90px] flex-col items-center justify-center gap-1 rounded-md border border-dashed border-line bg-white p-3 text-center text-xs text-muted">
        <button type="button" onClick={() => setLive(true)} className="inline-flex min-h-9 items-center rounded-md border border-line bg-white px-3 text-sm font-semibold text-ink hover:bg-canvas">
          Load live preview
        </button>
        <span>{title}. Loading it asks the ad network for an ad, which can count as an impression.</span>
      </div>
    );
  return (
    <iframe
      ref={frame}
      title={title}
      srcDoc={doc}
      sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
      referrerPolicy="no-referrer"
      className="block w-full rounded-md border border-dashed border-line bg-white"
      style={{ height }}
    />
  );
}

/**
 * Where the three ad slots sit on a Mini-Blog post, with what fills them. Used on
 * the Ads tab so it is clear what a zone is before picking one on a post.
 */
export function AdSlotMap({ top, content, bottom }: { top: string; content: string; bottom: string }) {
  const slot = (label: string, value: string) => (
    <div className="rounded-md border-2 border-dashed border-[#f79009] bg-[#fffaeb] px-3 py-2 text-center text-xs">
      <span className="block font-semibold text-[#93370d]">{label}</span>
      <span className="block text-[#b54708]">{value}</span>
    </div>
  );
  const line = (width: string) => <div className="h-2 rounded bg-line" style={{ width }} />;
  return (
    <div className="mx-auto w-full max-w-sm rounded-lg border border-line bg-canvas p-3" aria-label="Where ads appear on a post">
      <div className="mb-2 h-6 rounded bg-[#111827]" />
      {slot("Top ad", top)}
      <div className="mt-2 space-y-1.5 rounded-md border border-line bg-white p-3">
        <div className="h-3 w-2/3 rounded bg-[#d0d5dd]" />
        {line("100%")}
        {line("92%")}
        {line("96%")}
        <div className="py-1">{slot("Content ad: where the writer puts [content ad]", content)}</div>
        {line("100%")}
        {line("80%")}
        <div className="pt-1">{slot("Bottom ad: before or after the action box", bottom)}</div>
        <div className="mt-2 h-8 rounded bg-[#f2f4f7]" />
      </div>
    </div>
  );
}
