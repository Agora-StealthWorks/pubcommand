import { organizationHasModule, resolveOrgBySlug } from "@pubcommand/db";
import { renderIcs } from "../../../../../../modules/editorial/sync";
import { feedWindow, loadSyncEntries, readableBrands } from "./entries";
import { findFeedToken, hashFeedToken, parseFeedToken, touchFeedToken } from "./feed-tokens";

/**
 * The subscribe (ICS) feed: GET /api/calendar/feed/<token>.ics on the organization's host. No session: the
 * long random token is the key (read-only, revocable). Each request re-checks that the link's owner may still
 * read the Calendar, and shows only the brands they may see. Rendered feeds are kept for a few minutes and
 * each link is limited to a few requests a minute, so calendar apps polling it stay cheap.
 */

const CACHE_MS = 5 * 60 * 1000;
const LIMIT_PER_MINUTE = 20;

type CacheEntry = { body: string; at: number };
type Store = { cache: Map<string, CacheEntry>; hits: Map<string, number[]> };
const store: Store = ((globalThis as unknown as Record<symbol, Store>)[Symbol.for("pubcommand.calendar.feedStore")] ??= { cache: new Map(), hits: new Map() });

/** True when this link has been asked more than LIMIT_PER_MINUTE times in the last minute. */
export function overLimit(key: string, now = Date.now()): boolean {
  const recent = (store.hits.get(key) ?? []).filter((t) => now - t < 60_000);
  recent.push(now);
  store.hits.set(key, recent);
  if (store.hits.size > 5000) store.hits.delete(store.hits.keys().next().value!);
  return recent.length > LIMIT_PER_MINUTE;
}

function text(status: number, message: string, extra: Record<string, string> = {}) {
  return new Response(message, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", ...extra } });
}

export async function serveFeed(orgSlug: string | null, segment: string, now = new Date()): Promise<Response> {
  const notFound = () => text(404, "This calendar link does not work. It may have been turned off: make a new one in PubCommand → Calendar → Sync.");
  const token = parseFeedToken(segment);
  if (!orgSlug || !token) return notFound();
  const key = hashFeedToken(token);
  if (overLimit(key, now.getTime())) return text(429, "Too many requests for this calendar link. Try again in a minute.", { "retry-after": "60" });

  const org = await resolveOrgBySlug(orgSlug);
  if (!org || org.suspendedAt || !(await organizationHasModule(org.id, "editorial"))) return notFound();
  const row = await findFeedToken(org.id, token);
  if (!row) {
    store.cache.delete(key);
    return notFound();
  }
  const cached = store.cache.get(key);
  if (cached && now.getTime() - cached.at < CACHE_MS) return ics(cached.body);

  const readable = await readableBrands(org.id, row.userId);
  const brands = row.brandId ? readable.filter((b) => b.id === row.brandId) : readable;
  if (!brands.length) return notFound();
  const window = feedWindow(now);
  const entries = await loadSyncEntries(org.id, org.slug, brands, window.from, window.to);
  const name = row.brandId ? `${brands[0]!.name} (PubCommand)` : `${org.name} (PubCommand)`;
  const body = renderIcs({ name, entries, now });
  store.cache.set(key, { body, at: now.getTime() });
  if (store.cache.size > 500) store.cache.delete(store.cache.keys().next().value!);
  await touchFeedToken(org.id, row, now).catch(() => undefined);
  return ics(body);
}

function ics(body: string) {
  return new Response(body, {
    status: 200,
    headers: {
      "content-type": "text/calendar; charset=utf-8",
      "content-disposition": 'inline; filename="pubcommand-calendar.ics"',
      "cache-control": "private, max-age=300",
      "x-robots-tag": "noindex",
    },
  });
}
