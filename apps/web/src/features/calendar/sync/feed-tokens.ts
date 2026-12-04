import { createHash, randomBytes } from "node:crypto";
import { appendOrgAudit, tenantDb } from "@pubcommand/db";

/**
 * Private subscribe (ICS) links. The token is 32 random bytes; only its SHA-256 hash is stored, so a link
 * is shown once, when it is made. Revoking stamps revoked_at (the link stops working at once).
 */

const PREFIX = "pcf_";

export function newFeedToken(): string {
  return `${PREFIX}${randomBytes(32).toString("base64url")}`;
}

export function hashFeedToken(token: string): string {
  return createHash("sha256").update(`calendar-feed:${token}`).digest("hex");
}

/** A token as it may appear in a URL path ("pcf_…" or "pcf_….ics"), or null. */
export function parseFeedToken(segment: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(segment);
  } catch {
    // A malformed address (a stray "%"): not a link of ours.
    return null;
  }
  const token = decoded.replace(/\.ics$/i, "");
  return /^pcf_[A-Za-z0-9_-]{40,60}$/.test(token) ? token : null;
}

export type FeedTokenRow = { id: string; brandId: string | null; prefix: string; createdAt: Date; lastUsedAt: Date | null };

/**
 * Make a link for a person (one brand, or every brand they may see when brandId is null). One link per person per
 * choice: an existing link for the same choice is turned off (audited). Returns the token once.
 */
export async function createFeedToken(input: { organizationId: string; userId: string; brandId: string | null }): Promise<{ id: string; token: string; replaced: number }> {
  const db = tenantDb(input.organizationId);
  const old = await db.calendarFeedToken.findMany({ where: { userId: input.userId, brandId: input.brandId, revokedAt: null }, select: { id: true } });
  for (const row of old) await revokeFeedToken({ organizationId: input.organizationId, actorId: input.userId, id: row.id });
  const token = newFeedToken();
  const row = await tenantDb(input.organizationId).calendarFeedToken.create({
    data: { organizationId: input.organizationId, userId: input.userId, brandId: input.brandId, tokenHash: hashFeedToken(token), prefix: token.slice(0, PREFIX.length + 6) },
    select: { id: true },
  });
  await appendOrgAudit(input.organizationId, {
    actorId: input.userId,
    action: "calendar.feed.created",
    targetType: "calendar_feed_token",
    targetId: row.id,
    metadata: { brandId: input.brandId, allBrands: input.brandId === null },
  });
  return { id: row.id, token, replaced: old.length };
}

/** Turn off a link. People revoke their own; organization admins may revoke anyone's (`any`). */
export async function revokeFeedToken(input: { organizationId: string; actorId: string; id: string; any?: boolean }): Promise<boolean> {
  const { count } = await tenantDb(input.organizationId).calendarFeedToken.updateMany({
    where: { id: input.id, revokedAt: null, ...(input.any ? {} : { userId: input.actorId }) },
    data: { revokedAt: new Date(), revokedById: input.actorId },
  });
  if (count) await appendOrgAudit(input.organizationId, { actorId: input.actorId, action: "calendar.feed.revoked", targetType: "calendar_feed_token", targetId: input.id });
  return count > 0;
}

/** Make a new link for the same brand choice; the old one is turned off. */
export async function regenerateFeedToken(input: { organizationId: string; userId: string; id: string }): Promise<{ id: string; token: string; brandId: string | null } | null> {
  const old = await tenantDb(input.organizationId).calendarFeedToken.findFirst({ where: { id: input.id, userId: input.userId, revokedAt: null }, select: { brandId: true } });
  if (!old) return null;
  const made = await createFeedToken({ organizationId: input.organizationId, userId: input.userId, brandId: old.brandId });
  return { id: made.id, token: made.token, brandId: old.brandId };
}

/** A person's live links. */
export async function listFeedTokens(organizationId: string, userId: string): Promise<FeedTokenRow[]> {
  return tenantDb(organizationId).calendarFeedToken.findMany({
    where: { userId, revokedAt: null },
    orderBy: { createdAt: "desc" },
    select: { id: true, brandId: true, prefix: true, createdAt: true, lastUsedAt: true },
    take: 50,
  });
}

/** The live link behind a presented token, in this organization. */
export async function findFeedToken(organizationId: string, token: string): Promise<{ id: string; userId: string; brandId: string | null; lastUsedAt: Date | null } | null> {
  return tenantDb(organizationId).calendarFeedToken.findFirst({
    where: { tokenHash: hashFeedToken(token), revokedAt: null },
    select: { id: true, userId: true, brandId: true, lastUsedAt: true },
  });
}

/** Note a use, at most once an hour (calendar apps poll often; this keeps the feed cheap). */
export async function touchFeedToken(organizationId: string, row: { id: string; lastUsedAt: Date | null }, now = new Date()): Promise<void> {
  if (row.lastUsedAt && now.getTime() - row.lastUsedAt.getTime() < 60 * 60 * 1000) return;
  await tenantDb(organizationId).calendarFeedToken.updateMany({ where: { id: row.id }, data: { lastUsedAt: now } });
}
