import type { ChatActivity } from "@pubcommand/ai";

/**
 * In-process hub for answers being written. The BrainChat turn (running after the request in the
 * same server process) publishes every text update here, and the live stream route forwards them
 * to the browser at once instead of waiting for the database save (every 900 ms). When the turn
 * runs in another process (another replica, or after a restart) there is no entry and the route
 * reads the database instead, so this is only ever a speed-up.
 */
export type LiveState = { status: "RUNNING" | "DONE" | "FAILED"; text: string; activity: ChatActivity[]; error: string | null };
type Listener = (state: LiveState) => void;

const entries = new Map<string, { state: LiveState; listeners: Set<Listener>; updatedAt: number; cleanup?: ReturnType<typeof setTimeout> }>();

/** How long a finished answer stays here for a late listener. */
const KEEP_FINISHED_MS = 30_000;
/** An answer not updated for this long is dropped (a turn that hung); the database still has it. */
const MAX_IDLE_MS = 15 * 60_000;

function sweep(now = Date.now()) {
  for (const [id, entry] of entries) if (now - entry.updatedAt > MAX_IDLE_MS) entries.delete(id);
}

export function publishLive(messageId: string, patch: Partial<LiveState>): void {
  const existing = entries.get(messageId);
  if (!existing) sweep();
  // Once an answer has ended (done, failed or stopped), later updates from the turn are ignored.
  if (existing && existing.state.status !== "RUNNING") return;
  const entry = existing ?? { state: { status: "RUNNING", text: "", activity: [], error: null }, listeners: new Set<Listener>(), updatedAt: Date.now() };
  entry.state = { ...entry.state, ...patch };
  entry.updatedAt = Date.now();
  entries.set(messageId, entry);
  for (const listener of entry.listeners) {
    try {
      listener(entry.state);
    } catch {
      // A broken listener must never break the turn.
    }
  }
  if (entry.state.status !== "RUNNING") {
    if (entry.cleanup) clearTimeout(entry.cleanup);
    entry.cleanup = setTimeout(() => entries.delete(messageId), KEEP_FINISHED_MS);
    entry.cleanup.unref?.();
  }
}

/** The current state and a way to follow it, or null when this process is not writing that answer. */
export function followLive(messageId: string, listener: Listener): { state: LiveState; stop: () => void } | null {
  const entry = entries.get(messageId);
  if (!entry) return null;
  entry.listeners.add(listener);
  return { state: entry.state, stop: () => entry.listeners.delete(listener) };
}
