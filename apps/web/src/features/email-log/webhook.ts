import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Resend's webhooks (signed with Svix): checking the signature and reading the event.
 * Pure: no database. The route is app/api/webhooks/resend/route.ts.
 */

/** How old a delivery may be (seconds) before it is refused, so an old one can't be replayed. */
export const WEBHOOK_TOLERANCE_SECONDS = 5 * 60;

/**
 * True when the body was signed with this secret ("whsec_…", from the webhook's page in Resend):
 * HMAC-SHA256 of "<svix-id>.<svix-timestamp>.<body>" with the base64 part of the secret,
 * compared in constant time with each "v1,<signature>" in svix-signature.
 */
export function verifyResendWebhook(input: {
  secret: string;
  id: string | null;
  timestamp: string | null;
  signature: string | null;
  body: string;
  now?: Date;
}): boolean {
  if (!input.secret || !input.id || !input.timestamp || !input.signature) return false;
  const seconds = Number(input.timestamp);
  if (!Number.isFinite(seconds)) return false;
  const now = (input.now ?? new Date()).getTime() / 1000;
  if (Math.abs(now - seconds) > WEBHOOK_TOLERANCE_SECONDS) return false;
  let key: Buffer;
  try {
    key = Buffer.from(input.secret.replace(/^whsec_/, ""), "base64");
  } catch {
    return false;
  }
  if (key.length === 0) return false;
  const expected = createHmac("sha256", key).update(`${input.id}.${input.timestamp}.${input.body}`).digest();
  for (const part of input.signature.split(" ")) {
    const [version, value] = part.split(",", 2);
    if (version !== "v1" || !value) continue;
    const given = Buffer.from(value, "base64");
    if (given.length === expected.length && timingSafeEqual(given, expected)) return true;
  }
  return false;
}

export const TRACKED_EVENTS = [
  "email.delivered",
  "email.delivery_delayed",
  "email.bounced",
  "email.complained",
  "email.opened",
  "email.clicked",
] as const;
export type TrackedEvent = (typeof TRACKED_EVENTS)[number];

export type ResendEvent = { type: TrackedEvent; emailId: string; occurredAt: Date; url: string | null };

/** The parts of a webhook body the log uses, or null for events it doesn't track (or a body it can't read). */
export function parseResendEvent(body: string): ResendEvent | null {
  let value: unknown;
  try {
    value = JSON.parse(body);
  } catch {
    return null;
  }
  if (!value || typeof value !== "object") return null;
  const event = value as { type?: unknown; created_at?: unknown; data?: { email_id?: unknown; click?: { link?: unknown } } };
  if (typeof event.type !== "string" || !(TRACKED_EVENTS as readonly string[]).includes(event.type)) return null;
  const emailId = event.data?.email_id;
  if (typeof emailId !== "string" || !emailId || emailId.length > 200) return null;
  const at = typeof event.created_at === "string" ? new Date(event.created_at) : new Date();
  const link = event.data?.click?.link;
  return {
    type: event.type as TrackedEvent,
    emailId,
    occurredAt: Number.isNaN(at.getTime()) ? new Date() : at,
    url: typeof link === "string" && /^https?:\/\//i.test(link) ? link.slice(0, 2000) : null,
  };
}
