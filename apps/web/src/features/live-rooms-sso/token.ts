import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { ChatroomRole } from "./roles";

/**
 * Staff sign-in token for Live Rooms (Webinar Rooms). PubCommand signs it; the Rooms app checks it
 * at `POST <rooms origin>/live/api/staff/sso`.
 *
 *   token = base64url(JSON payload) + "." + base64url(HMAC-SHA256(key, <that base64url payload string>))
 *   key   = hex SHA-256("staff-sso:" + ROOMS_API_TOKEN), used as a string (Rooms calls the token ADMIN_API_TOKEN)
 *
 * The token lives 120 seconds and carries a random nonce so Rooms can refuse a replay.
 */

export const STAFF_TOKEN_TTL_SECONDS = 120;

/** `label` (optional, 24 characters at most) is shown in chat instead of the role name. */
export type StaffRole = { brandRef: string; role: Exclude<ChatroomRole, "none">; label?: string };

export type StaffTokenPayload = {
  v: 1;
  sub: string;
  name: string;
  photoUrl: string | null;
  roles: StaffRole[];
  iat: number;
  exp: number;
  nonce: string;
};

export function base64url(input: Buffer | string): string {
  return Buffer.from(input).toString("base64url");
}

/** The HMAC key is the hex string of SHA-256("staff-sso:" + token), as Webinar Rooms' ssoKey() builds it. */
export function staffSsoKey(roomsApiToken: string): string {
  return createHash("sha256").update(`staff-sso:${roomsApiToken}`, "utf8").digest("hex");
}

export function buildStaffPayload(input: {
  userId: string;
  name: string;
  photoUrl: string | null;
  roles: StaffRole[];
  now?: Date;
  nonce?: string;
}): StaffTokenPayload {
  const iat = Math.floor((input.now ?? new Date()).getTime() / 1000);
  return {
    v: 1,
    sub: input.userId,
    name: input.name,
    photoUrl: input.photoUrl,
    roles: input.roles,
    iat,
    exp: iat + STAFF_TOKEN_TTL_SECONDS,
    nonce: input.nonce ?? randomBytes(16).toString("base64url"),
  };
}

export function signStaffToken(payload: StaffTokenPayload, roomsApiToken: string): string {
  const body = base64url(JSON.stringify(payload));
  const signature = createHmac("sha256", staffSsoKey(roomsApiToken)).update(body, "utf8").digest();
  return `${body}.${base64url(signature)}`;
}

/** Checks the signature only (expiry and nonce are the Rooms side's job). Used by tests. */
export function verifyStaffToken(token: string, roomsApiToken: string): StaffTokenPayload | null {
  const [body, signature, extra] = token.split(".");
  if (!body || !signature || extra !== undefined) return null;
  const expected = createHmac("sha256", staffSsoKey(roomsApiToken)).update(body, "utf8").digest();
  const given = Buffer.from(signature, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    return JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as StaffTokenPayload;
  } catch {
    return null;
  }
}

/**
 * The `return` address must be on a Live Rooms address: any brand's stored room host or
 * ROOMS_PUBLIC_URL (`allowedRoomOrigins`, features/rooms/brand-host.ts), or an existing
 * organization's PubCommand address (`orgSlugOfRoomsOrigin`, checked by the staff sign-in route).
 * Compares parsed origins exactly, so `https://watch.example.org.evil.com` does not pass for
 * `https://watch.example.org`.
 */
export function allowedReturnUrl(value: string | null | undefined, roomsAddresses: string | readonly string[]): string | null {
  if (!value) return null;
  try {
    const target = new URL(value);
    if (target.protocol !== "https:" && target.protocol !== "http:") return null;
    if (target.username || target.password) return null;
    const origins = (typeof roomsAddresses === "string" ? [roomsAddresses] : roomsAddresses).flatMap((address) => {
      try {
        return [new URL(address).origin];
      } catch {
        return [];
      }
    });
    if (!origins.includes(target.origin)) return null;
    return target.toString();
  } catch {
    return null;
  }
}

/** The display name sent to Rooms: the person's name, or the part of the email before the @. */
export function staffDisplayName(name: string | null | undefined, email: string): string {
  const trimmed = (name ?? "").trim();
  if (trimmed) return trimmed;
  return email.split("@")[0] || email;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** The room address with `staff=none`, so Webinar Rooms stops sending this person here. */
export function withStaffNone(url: string): string {
  const next = new URL(url);
  next.searchParams.set("staff", "none");
  return next.toString();
}

/** PubCommand's links into a room go through staff sign-in (silently: non-staff just open the room). */
export function staffRoomHref(roomUrl: string): string {
  return `/api/live-rooms/staff-sign-in?silent=1&return=${encodeURIComponent(roomUrl)}`;
}
