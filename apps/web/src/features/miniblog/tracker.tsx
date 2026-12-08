"use client";

import { useEffect, useRef } from "react";

/**
 * The Mini-Blog's first-party tracker on public pages (see
 * modules/miniblog/engagement.ts). It:
 * - loads the view pixel with the page's own query (utm_* and custom parameters;
 *   the server keeps only the organization's tracked keys) and the referrer's host;
 * - counts time on page while the page is visible and the reader was active in
 *   the last 30 seconds, and the deepest scroll; sends both once when the reader
 *   leaves or hides the page (and again if they come back and leave again);
 * - counts a click inside an ad zone (a link in the network's code, or focus
 *   moving into the network's iframe).
 * Without JavaScript the <noscript> pixel in BlogShell still counts the view.
 */
export function MiniBlogTracker({ pixel, postId, engage = true }: { pixel: string; postId: string | null; engage?: boolean }) {
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    query.delete("p");
    query.delete("ref");
    if (postId) query.set("p", postId);
    try {
      const ref = document.referrer ? new URL(document.referrer).host : "";
      if (ref && ref !== window.location.host) query.set("ref", ref);
    } catch {
      // No usable referrer.
    }
    new Image().src = `${pixel}?${query.toString()}`;
    // Time, scroll and ad clicks are measured on a post's own page only (the home page also shows the archive).
    if (!postId || !engage) return;

    const send = (body: Record<string, unknown>) => {
      const json = JSON.stringify({ p: postId, ...body });
      if (navigator.sendBeacon?.(pixel, new Blob([json], { type: "application/json" }))) return;
      void fetch(pixel, { method: "POST", body: json, keepalive: true, headers: { "content-type": "application/json" } }).catch(() => undefined);
    };

    let active = 0;
    let lastTick = Date.now();
    let lastInput = Date.now();
    let maxScroll = 0;
    let sentMs = 0;
    let sentScroll = -1;
    const tick = () => {
      const now = Date.now();
      if (document.visibilityState === "visible" && now - lastInput < 30_000) active += Math.min(now - lastTick, 5_000);
      lastTick = now;
    };
    const measureScroll = () => {
      const doc = document.documentElement;
      const height = Math.max(doc.scrollHeight - window.innerHeight, 1);
      maxScroll = Math.max(maxScroll, Math.min(100, Math.round(((window.scrollY || doc.scrollTop) / height) * 100)));
      if (doc.scrollHeight <= window.innerHeight + 4) maxScroll = 100;
    };
    const input = () => {
      tick();
      lastInput = Date.now();
    };
    const flush = () => {
      tick();
      measureScroll();
      if (active > sentMs + 999 || maxScroll > sentScroll) {
        sentMs = active;
        sentScroll = maxScroll;
        send({ ms: active, s: maxScroll });
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
      else {
        lastTick = Date.now();
        lastInput = Date.now();
      }
    };
    const onScroll = () => {
      input();
      measureScroll();
    };

    // Clicks inside ad zones: a link in the code, or focus moving into the network's iframe.
    let hoveredZone: string | null = null;
    const zones = [...document.querySelectorAll<HTMLElement>("[data-ad-zone]")];
    const zoneOf = (element: Element | null) => element?.closest<HTMLElement>("[data-ad-zone]")?.dataset.adZone ?? null;
    const lastZoneClick = new Map<string, number>();
    const zoneClick = (zone: string | null) => {
      if (!zone) return;
      const now = Date.now();
      if (now - (lastZoneClick.get(zone) ?? 0) < 1_500) return;
      lastZoneClick.set(zone, now);
      send({ z: zone });
    };
    const onClick = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest("a")) zoneClick(zoneOf(target));
    };
    const onBlur = () => {
      window.setTimeout(() => {
        const focused = document.activeElement;
        // Only when the pointer is over the zone that owns the focused iframe: ad units that focus themselves are not clicks.
        if (focused instanceof HTMLIFrameElement && hoveredZone && zoneOf(focused) === hoveredZone) zoneClick(hoveredZone);
      }, 0);
    };
    const enter = (event: Event) => (hoveredZone = (event.currentTarget as HTMLElement).dataset.adZone ?? null);
    const leave = () => (hoveredZone = null);
    for (const zone of zones) {
      zone.addEventListener("pointerenter", enter);
      zone.addEventListener("pointerleave", leave);
    }

    const timer = window.setInterval(tick, 1_000);
    measureScroll();
    const events: [string, EventListener][] = [
      ["mousemove", input],
      ["keydown", input],
      ["touchstart", input],
      ["pointerdown", input],
    ];
    for (const [name, handler] of events) window.addEventListener(name, handler, { passive: true });
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("pagehide", flush);
    window.addEventListener("blur", onBlur);
    document.addEventListener("visibilitychange", onVisibility);
    document.addEventListener("click", onClick, true);
    return () => {
      flush();
      window.clearInterval(timer);
      for (const [name, handler] of events) window.removeEventListener(name, handler);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("visibilitychange", onVisibility);
      document.removeEventListener("click", onClick, true);
      for (const zone of zones) {
        zone.removeEventListener("pointerenter", enter);
        zone.removeEventListener("pointerleave", leave);
      }
    };
  }, [pixel, postId, engage]);
  return null;
}

/**
 * An ad zone's network code, live on the public page. Markup set with
 * innerHTML never runs its <script> tags, so each script is re-created as a
 * real script element (the way ad networks expect to be loaded). Code that
 * relies on document.write after the page has loaded cannot work; networks give
 * an async tag for that.
 */
export function AdCodeRunner({ html, zone }: { html: string; zone: string }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    element.innerHTML = html;
    for (const old of [...element.querySelectorAll("script")]) {
      const script = document.createElement("script");
      for (const attribute of [...old.attributes]) script.setAttribute(attribute.name, attribute.value);
      script.text = old.text;
      old.replaceWith(script);
    }
    return () => {
      element.innerHTML = "";
    };
  }, [html]);
  return <div ref={box} className="mb-adcode" data-ad-zone={zone} suppressHydrationWarning />;
}
