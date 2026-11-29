import { randomBytes } from "node:crypto";
import { platformTx } from "@pubcommand/db";
import { RATE_WINDOW_MS, hashKey } from "../../../../../modules/support/keys";

/**
 * Access-profile keys (pcs_…), as in Merlin: a profile's key IS its scope, the audiences it may
 * read. Shown once; only the SHA-256 is stored. Used by AI chat tools and by the webhook tools
 * pushed to a profile's ElevenLabs agent.
 */

export const PLATFORM_SUPPORT_KEY_PREFIX = "pcs_";
const KEY_FORMAT = /^pcs_[A-Za-z0-9_-]{43}$/;
/** Calls per minute per profile (in-process window; one web service). */
export const PLATFORM_SUPPORT_RATE_LIMIT = 120;

export function mintPlatformSupportKey(): { key: string; prefix: string; hash: string } {
  const key = `${PLATFORM_SUPPORT_KEY_PREFIX}${randomBytes(32).toString("base64url")}`;
  return { key, prefix: key.slice(0, 10), hash: hashKey(key) };
}

export function presentedPlatformKey(headers: { get(name: string): string | null }): string | null {
  const auth = headers.get("authorization") ?? "";
  const key = /^Bearer\s+(\S+)\s*$/i.exec(auth)?.[1] ?? headers.get("x-api-key")?.trim() ?? "";
  return KEY_FORMAT.test(key) ? key : null;
}

const windows = new Map<string, number[]>();

export type ProfileAuth = { ok: true; profile: { id: string; name: string; audiences: string[] } } | { ok: false; status: number; error: string };

/** The live profile behind a key, or why the call is refused. */
export async function authenticatePlatformKey(headers: { get(name: string): string | null }): Promise<ProfileAuth> {
  const key = presentedPlatformKey(headers);
  if (!key) return { ok: false, status: 401, error: "Send a PubCommand Support key: Authorization: Bearer pcs_…" };
  const row = await platformTx((tx) => tx.platformSupportProfile.findUnique({ where: { keyHash: hashKey(key) }, select: { id: true, name: true, audiences: true, archivedAt: true } }));
  if (!row || row.archivedAt) return { ok: false, status: 401, error: "That key is not valid." };
  const now = Date.now();
  const recent = (windows.get(row.id) ?? []).filter((at) => now - at < RATE_WINDOW_MS);
  if (recent.length >= PLATFORM_SUPPORT_RATE_LIMIT) return { ok: false, status: 429, error: "Too many requests. Try again in a minute." };
  recent.push(now);
  windows.set(row.id, recent);
  await platformTx((tx) => tx.platformSupportProfile.update({ where: { id: row.id }, data: { lastUsedAt: new Date() } })).catch(() => undefined);
  return { ok: true, profile: { id: row.id, name: row.name, audiences: row.audiences } };
}

const HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" };

export function apiJson(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: HEADERS });
}
