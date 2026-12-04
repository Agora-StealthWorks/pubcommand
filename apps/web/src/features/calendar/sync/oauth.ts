import { cookieDomain, decryptSecret, encryptSecret } from "@pubcommand/auth";
import { SYNC_CALLBACK_PATH } from "../../../../../../modules/editorial/sync-providers";

/**
 * The short-lived cookie that ties a "Connect" press to its callback: the state's nonce, the PKCE verifier and the
 * redirect address, sealed with AUTH_SECRET. httpOnly, sent only to the callback path, 15 minutes. The callback
 * checks the nonce against the signed state and clears the cookie, so each state works once.
 */
export const OAUTH_COOKIE = "pc_calendar_oauth";
export const OAUTH_COOKIE_MAX_AGE = 15 * 60;
const PURPOSE = "calendar-sync-oauth";

export type OAuthCookie = { nonce: string; verifier: string; redirectUri: string };

export function sealOAuthCookie(value: OAuthCookie, secret: string): string {
  return encryptSecret(JSON.stringify(value), secret, PURPOSE);
}

export function openOAuthCookie(sealed: string | undefined, secret: string): OAuthCookie | null {
  if (!sealed) return null;
  const plain = decryptSecret(sealed, secret, PURPOSE);
  if (!plain) return null;
  try {
    const value = JSON.parse(plain) as Partial<OAuthCookie>;
    return typeof value.nonce === "string" && typeof value.verifier === "string" && typeof value.redirectUri === "string" ? (value as OAuthCookie) : null;
  } catch {
    return null;
  }
}

/** Cookie options: on the shared cookie domain (the callback runs on the app host), only for the callback path. */
export function oauthCookieOptions(secure: boolean, maxAge = OAUTH_COOKIE_MAX_AGE) {
  const domain = cookieDomain(process.env.ROOT_DOMAIN ?? "");
  return { httpOnly: true, secure, sameSite: "lax" as const, path: SYNC_CALLBACK_PATH, maxAge, ...(domain ? { domain } : {}) };
}

/** Nonces already used by this process: a replayed callback is refused even if the cookie came back. */
type UsedNonces = Map<string, number>;
const USED_KEY = Symbol.for("pubcommand.calendar.oauthNonces");

export function useNonceOnce(nonce: string, now = Date.now()): boolean {
  const store = globalThis as unknown as Record<symbol, UsedNonces | undefined>;
  const used = (store[USED_KEY] ??= new Map());
  for (const [key, expires] of used) if (expires < now) used.delete(key);
  if (used.has(nonce)) return false;
  used.set(nonce, now + OAUTH_COOKIE_MAX_AGE * 1000);
  return true;
}
