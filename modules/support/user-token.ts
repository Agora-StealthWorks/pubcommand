/**
 * The user context token for PubCommand Support agents. Server-only (node:crypto).
 *
 * The chat widget gets a short-lived token for the signed-in person; the agent passes it to
 * its tools (get_user_context, search, article). The token carries only the user id and an
 * expiry, signed with HMAC-SHA256 under a key derived from AUTH_SECRET. Everything else
 * (name, organizations, roles, apps, audiences) is looked up again on the server for each
 * call, so nothing a client sends about itself is trusted.
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const USER_TOKEN_PREFIX = "pcu";
export const USER_TOKEN_TTL_SECONDS = 2 * 60 * 60;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function key(secret: string): Buffer {
  if (secret.length < 16) throw new Error("AUTH_SECRET must be at least 16 characters.");
  return createHash("sha256").update(`support-user-context:${secret}`).digest();
}

function sign(payload: string, secret: string): string {
  return createHmac("sha256", key(secret)).update(payload).digest("base64url");
}

export function signUserToken(userId: string, secret: string, nowSeconds = Math.floor(Date.now() / 1000), ttlSeconds = USER_TOKEN_TTL_SECONDS): string {
  if (!UUID.test(userId)) throw new Error("A user id is required.");
  const payload = Buffer.from(JSON.stringify({ u: userId.toLowerCase(), exp: nowSeconds + ttlSeconds })).toString("base64url");
  return `${USER_TOKEN_PREFIX}.${payload}.${sign(payload, secret)}`;
}

export type TokenCheck = { ok: true; userId: string; expiresAt: number } | { ok: false; reason: "missing" | "malformed" | "signature" | "expired" };

export function verifyUserToken(token: string | null | undefined, secret: string, nowSeconds = Math.floor(Date.now() / 1000)): TokenCheck {
  if (!token) return { ok: false, reason: "missing" };
  const [prefix, payload, signature] = token.trim().split(".");
  if (prefix !== USER_TOKEN_PREFIX || !payload || !signature || token.length > 600) return { ok: false, reason: "malformed" };
  const expected = Buffer.from(sign(payload, secret));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return { ok: false, reason: "signature" };
  let data: { u?: unknown; exp?: unknown };
  try {
    data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { u?: unknown; exp?: unknown };
  } catch {
    return { ok: false, reason: "malformed" };
  }
  if (typeof data.u !== "string" || !UUID.test(data.u) || typeof data.exp !== "number") return { ok: false, reason: "malformed" };
  if (data.exp < nowSeconds) return { ok: false, reason: "expired" };
  return { ok: true, userId: data.u, expiresAt: data.exp };
}
