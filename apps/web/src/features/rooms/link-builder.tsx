"use client";

import { Button } from "@pubcommand/ui";
import { useState } from "react";
import { MERGE_PLATFORMS, MERGE_TAGS, roomLinks, type MergePlatform } from "../../../../../modules/rooms/rooms";

/** Copies a value; when the browser refuses (no https, no permission) it says to copy by hand. */
export function CopyButton({ value }: { value: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  return (
    <Button
      type="button"
      variant="secondary"
      className="shrink-0"
      aria-live="polite"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setState("copied");
        } catch {
          setState("failed");
        }
        setTimeout(() => setState("idle"), 2500);
      }}
    >
      {state === "copied" ? "Copied" : state === "failed" ? "Press Ctrl+C" : "Copy"}
    </Button>
  );
}

function CopyRow({ label, help, value }: { label: string; help: string; value: string }) {
  return (
    <div className="space-y-1">
      <p className="text-sm font-semibold">{label}</p>
      <p className="text-xs text-muted">{help}</p>
      <div className="flex min-w-0 gap-2">
        <input readOnly value={value} aria-label={label} className="pc-control min-w-0 flex-1 font-mono text-xs" onFocus={(e) => e.currentTarget.select()} />
        <CopyButton value={value} />
      </div>
    </div>
  );
}

/** Room → Links: the room link, the one-click join link with merge tags, and the short link. */
export function LinkBuilder({ origin, slug, shortCode, evergreen }: { origin: string; slug: string; shortCode: string | null; evergreen: boolean }) {
  const [platform, setPlatform] = useState<MergePlatform>("other");
  const [source, setSource] = useState("");
  const [session, setSession] = useState(evergreen ? "next" : "");
  const [at, setAt] = useState("");
  const sessionValue = session === "at" ? (at ? new Date(at).toISOString() : "") : session;
  const links = roomLinks(origin, { slug, shortCode }, { platform, source, session: sessionValue });
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1.5">
          <label htmlFor="lk-platform" className="text-sm font-medium">
            Email platform
          </label>
          <select id="lk-platform" className="pc-control w-full" value={platform} onChange={(e) => setPlatform(e.target.value as MergePlatform)}>
            {MERGE_PLATFORMS.map((p) => (
              <option key={p} value={p}>
                {MERGE_TAGS[p].label}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="lk-source" className="text-sm font-medium">
            Source (optional)
          </label>
          <input id="lk-source" className="pc-control w-full" maxLength={80} placeholder="newsletter" value={source} onChange={(e) => setSource(e.target.value)} aria-describedby="lk-source-help" />
          <p id="lk-source-help" className="text-xs text-muted">
            Where the link is used, for example newsletter or ad. Shows on the Sign-ups tab.
          </p>
        </div>
        {evergreen ? (
          <div className="space-y-1.5">
            <label htmlFor="lk-session" className="text-sm font-medium">
              Session
            </label>
            <select id="lk-session" className="pc-control w-full" value={session} onChange={(e) => setSession(e.target.value)}>
              <option value="next">The next session</option>
              <option value="now">Watch now</option>
              <option value="pick">Let them pick</option>
              <option value="at">A set time…</option>
            </select>
          </div>
        ) : null}
      </div>
      {evergreen && session === "at" ? (
        <div className="space-y-1.5">
          <label htmlFor="lk-at" className="text-sm font-medium">
            Session time (your computer&apos;s time zone)
          </label>
          <input id="lk-at" type="datetime-local" className="pc-control w-full sm:w-64" value={at} onChange={(e) => setAt(e.target.value)} />
        </div>
      ) : null}
      <CopyRow label="Room link" help="Opens the room. People who aren't in yet see the entry page." value={links.room} />
      <CopyRow
        label="One-click join (for emails)"
        help={`Signs readers in with their name and email from your ${MERGE_TAGS[platform].label === "Other" ? "email platform" : MERGE_TAGS[platform].label} merge tags, then opens the room. Use it only in emails to your own list.`}
        value={links.join}
      />
      {links.short ? <CopyRow label="Short link" help="Easy to say on air or type." value={links.short} /> : null}
    </div>
  );
}
