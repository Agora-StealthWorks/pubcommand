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
  const token = decodeURIComponent(segment).replace(/\.ics$/i, "");
  return /^pcf_[A-Za-z0-9_-]{40,60}$/.test(token) ? token : null;
}

export type FeedTokenRow = { id: string; brandId: string | null; prefix: string; createdAt: Date; lastUsedAt: Date | null };

/** Make a link for a person (one brand, or every brand they may see when brandId is null). Returns the token once. */
export async function createFeedToken(input: { organizationId: string; userId: string; brandId: string | null }): Promise<{ id: string; token: string }> {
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
  return { id: row.id, token };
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

/** Make a new link for the same brand choice and turn the old one off. */
export async function regenerateFeedToken(input: { organizationId: string; userId: string; id: string }): Promise<{ id: string; token: string } | null> {
  const old = await tenantDb(input.organizationId).calendarFeedToken.findFirst({ where: { id: input.id, userId: input.userId, revokedAt: null }, select: { brandId: true } });
  if (!old) return null;
  await revokeFeedToken({ organizationId: input.organizationId, actorId: input.userId, id: input.id });
  return createFeedToken({ organizationId: input.organizationId, userId: input.userId, brandId: old.brandId });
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
