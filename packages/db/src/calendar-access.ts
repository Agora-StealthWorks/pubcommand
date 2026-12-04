import type { Prisma } from "@prisma/client";

/** A Microsoft / Google grant to revoke after the transaction (the refresh token, still encrypted). */
export type CalendarGrant = { provider: string; refreshTokenEnc: string };

/**
 * A person leaves an organization (or their account is deleted): their Calendar sync connections are deleted and
 * their subscribe links turned off, in that organization or (organizationId null) everywhere. Runs inside the
 * caller's transaction (RLS bypass on). Returns the grants so the app can revoke them with the provider afterwards.
 */
export async function dropCalendarAccess(tx: Prisma.TransactionClient, input: { userId: string; organizationId: string | null; actorId: string }): Promise<CalendarGrant[]> {
  // Across organizations, whatever the caller's transaction already set.
  await tx.$executeRaw`SELECT set_config('app.bypass_rls', 'on', true)`;
  const scope = { userId: input.userId, ...(input.organizationId ? { organizationId: input.organizationId } : {}) };
  const connections = await tx.calendarSyncConnection.findMany({ where: scope, select: { id: true, organizationId: true, provider: true, refreshTokenEnc: true } });
  if (connections.length) await tx.calendarSyncConnection.deleteMany({ where: { id: { in: connections.map((c) => c.id) } } });
  const tokens = await tx.calendarFeedToken.findMany({ where: { ...scope, revokedAt: null }, select: { id: true, organizationId: true } });
  if (tokens.length) await tx.calendarFeedToken.updateMany({ where: { id: { in: tokens.map((t) => t.id) } }, data: { revokedAt: new Date(), revokedById: input.actorId } });
  for (const c of connections) {
    await tx.auditLog.create({ data: { organizationId: c.organizationId, actorId: input.actorId, action: "calendar.sync.disconnected", targetType: "calendar_sync_connection", targetId: c.id, metadata: { provider: c.provider, reason: "member left" } } });
  }
  for (const t of tokens) {
    await tx.auditLog.create({ data: { organizationId: t.organizationId, actorId: input.actorId, action: "calendar.feed.revoked", targetType: "calendar_feed_token", targetId: t.id, metadata: { reason: "member left" } } });
  }
  return connections.map((c) => ({ provider: c.provider, refreshTokenEnc: c.refreshTokenEnc }));
}
