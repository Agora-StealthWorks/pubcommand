/**
 * One upstream read per source per minute, however many people have the page open. Kept on globalThis: pages and
 * server actions are bundled separately, so a module-level Map would not be shared.
 */
type Entry = { at: number; value?: unknown; pending?: Promise<unknown>; error?: unknown; errorAt?: number };
const KEY = Symbol.for("pubcommand.liveReporting.cache");
const g = globalThis as unknown as { [KEY]?: Map<string, Entry> };

function store(): Map<string, Entry> {
  return (g[KEY] ??= new Map());
}

export const LIVE_TTL_MS = 55_000;
/** A failed read is remembered this long, so a feed that is down is not hit by every open page. */
export const LIVE_ERROR_TTL_MS = 30_000;

/** The cached value when it is younger than ttl; otherwise one shared call to load. A failure is thrown again for LIVE_ERROR_TTL_MS. */
export async function cached<T>(key: string, load: () => Promise<T>, ttl = LIVE_TTL_MS, now = Date.now): Promise<T> {
  const map = store();
  const hit = map.get(key);
  if (hit && "value" in hit && now() - hit.at < ttl) return hit.value as T;
  if (hit?.errorAt !== undefined && now() - hit.errorAt < Math.min(ttl, LIVE_ERROR_TTL_MS)) throw hit.error;
  if (hit?.pending) return hit.pending as Promise<T>;
  const pending = load().then(
    (value) => {
      map.set(key, { at: now(), value });
      return value;
    },
    (error: unknown) => {
      map.set(key, { at: hit?.at ?? 0, error, errorAt: now() });
      throw error;
    },
  );
  map.set(key, { at: hit?.at ?? 0, pending });
  return pending;
}

export function clearLiveCache(prefix = ""): void {
  for (const key of [...store().keys()]) if (key.startsWith(prefix)) store().delete(key);
}
