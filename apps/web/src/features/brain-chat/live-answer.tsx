"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { activityText, type Activity } from "./activity-labels";

type Live = { status: string; html: string; error: string | null; activity: Activity[] };

const POLL_MS = 600;
/** Reconnect attempts before falling back to polling. */
const STREAM_RETRIES = 3;
/** The stream's first event arrives at once; nothing by then means something holds it back, so poll. */
const FIRST_EVENT_MS = 3000;

/**
 * The answer being written, updated in place as it streams. It follows the live route's event
 * stream (each update as it is written) and falls back to polling the same route when streaming
 * is not possible. The page refreshes once when the answer is done.
 */
export function LiveAnswer({ chatId, initial }: { chatId: string; initial: Live }) {
  const router = useRouter();
  const [live, setLive] = useState<Live>(initial);
  const [seconds, setSeconds] = useState(0);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let stopped = false;
    let source: EventSource | null = null;
    const url = `/brain/chat/${chatId}/live`;
    const tick = setInterval(() => setSeconds((s) => s + 1), 1000);
    const apply = (next: Live) => setLive({ ...next, activity: Array.isArray(next.activity) ? next.activity : [] });
    const finish = () => {
      if (stopped) return;
      stopped = true;
      source?.close();
      router.refresh();
    };

    const poll = async () => {
      while (!stopped) {
        await new Promise((resolve) => setTimeout(resolve, POLL_MS));
        try {
          const response = await fetch(url, { cache: "no-store" });
          // The chat is gone or no longer ours: stop and let the page show what it can.
          if (response.status === 403 || response.status === 404) return finish();
          if (!response.ok) continue;
          const next = (await response.json()) as Live;
          apply(next);
          if (next.status !== "RUNNING") return finish();
        } catch {
          // Try again on the next tick.
        }
      }
    };

    let failures = 0;
    const connect = () => {
      if (stopped) return;
      if (typeof EventSource === "undefined" || failures >= STREAM_RETRIES) return void poll();
      const opened = new EventSource(url);
      source = opened;
      let heard = false;
      const silent = setTimeout(() => {
        if (heard || stopped) return;
        opened.close();
        void poll();
      }, FIRST_EVENT_MS);
      source.addEventListener("answer", (event) => {
        heard = true;
        clearTimeout(silent);
        failures = 0;
        apply(JSON.parse((event as MessageEvent<string>).data) as Live);
      });
      source.addEventListener("done", () => finish());
      source.onerror = () => {
        clearTimeout(silent);
        opened.close();
        failures += 1;
        // The stream also ends on its own after a while; reconnect (or poll) while the answer runs.
        if (!stopped) setTimeout(connect, 500 * failures);
      };
    };
    connect();
    return () => {
      stopped = true;
      source?.close();
      clearInterval(tick);
    };
  }, [chatId, router]);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [live.html, live.activity.length]);
  const step = live.activity.at(-1);
  return (
    <div className="min-w-0 rounded-xl border border-line bg-white px-4 py-3">
      {step ? (
        <p className="mb-2 border-b border-line pb-2 text-xs text-muted" aria-live="polite">
          {step.ok ? "•" : "⚠"} {activityText(step)}
          {live.activity.length > 1 ? <span className="ml-1 opacity-70">· {live.activity.length} steps</span> : null}
        </p>
      ) : null}
      {live.html ? <div className="brain-prose" dangerouslySetInnerHTML={{ __html: live.html }} /> : <p className="text-sm text-muted">{step ? "Looking into it…" : "Thinking…"}</p>}
      <p className="mt-2 text-xs text-muted">
        Answering · <span className="tabular-nums">{seconds}s</span>
      </p>
      {live.status === "FAILED" && live.error ? <p className="mt-2 text-sm text-[#912018]">{live.error}</p> : null}
      <div ref={end} />
    </div>
  );
}
