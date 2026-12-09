import Link from "next/link";
import { MODE_LABELS, type RoomMode } from "../../../../../modules/rooms/rooms";

/** Shown when ROOMS_API_URL / ROOMS_API_TOKEN are not set on this server. */
export function NotConnected() {
  return (
    <div className="max-w-2xl rounded-xl border border-line bg-white p-5">
      <h2 className="text-base font-semibold">Live Rooms is not connected yet</h2>
      <p className="mt-1 text-sm text-muted">
        Live Rooms runs on its own site (Webinar Rooms). PubCommand needs its address and admin key: ROOMS_API_URL and ROOMS_API_TOKEN. Ask a platform admin to set them.
      </p>
    </div>
  );
}

/** A Webinar Rooms problem (down, wrong key, record gone or in another brand). */
export function ApiProblem({ message }: { message: string }) {
  return (
    <div className="max-w-2xl rounded-xl border border-[#fecdca] bg-[#fef3f2] p-5 text-sm text-[#912018]">
      <p className="font-semibold">Could not open this in Webinar Rooms</p>
      <p className="mt-1">{message}</p>
    </div>
  );
}

export function StatusBadge({ status }: { status: "LIVE" | "OFFLINE" }) {
  return status === "LIVE" ? (
    <span className="inline-flex items-center gap-1 rounded-full bg-[#b42318] px-2 py-0.5 text-xs font-bold uppercase tracking-wide text-white">● Live</span>
  ) : (
    <span className="inline-flex items-center rounded-full border border-line px-2 py-0.5 text-xs font-semibold text-muted">Offline</span>
  );
}

export function ModeBadge({ mode, pending }: { mode: RoomMode; pending?: RoomMode | null }) {
  return (
    <span className="inline-flex items-center rounded-full bg-canvas px-2 py-0.5 text-xs font-semibold text-ink">
      {MODE_LABELS[mode]}
      {pending && pending !== mode ? ` → ${MODE_LABELS[pending]}` : ""}
    </span>
  );
}

export function BackToRooms() {
  return (
    <Link href="/rooms" className="text-sm text-accent hover:underline">
      ← All rooms
    </Link>
  );
}
