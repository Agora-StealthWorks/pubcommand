import { decryptSecret, encryptSecret } from "@pubcommand/auth";
import { buildSiteUrl } from "@pubcommand/core";
import { appendOrgAudit, rawPrisma, tenantDb, type Prisma } from "@pubcommand/db";
import { fromDay, toDay } from "../../../../../../modules/editorial/dates";
import { planSync, contentHash, type SyncMapping } from "../../../../../../modules/editorial/sync";
import { calendarClient, providerEnv, refreshTokens, revokeGrant, SYNC_CALLBACK_PATH, SyncApiError, type FetchLike, type SyncProvider, type TokenSet } from "../../../../../../modules/editorial/sync-providers";
import { loadSyncEntries, organizationSlug, readableBrands, syncWindow } from "./entries";

/**
 * Direct sync to a Microsoft 365 or Google calendar. A connection belongs to the person who connected it and
 * syncs the brands they picked, limited to what they may see now. Each run compares what should be in the
 * remote calendar with calendar_sync_items (what was sent before) and creates, updates or deletes remote
 * events. Saves in the Calendar ask for a run (sync_requested_at); the editorial.calendar-sync job runs every
 * minute and also re-checks every connection every 15 minutes, which catches changes made anywhere else.
 * Tokens are encrypted with AUTH_SECRET and never leave the server.
 */

const TOKEN_PURPOSE = "calendar-sync-token";
/** A run that has not finished in this long is taken over. */
const STALE_RUN_MS = 5 * 60 * 1000;
/** Every connection is re-checked this often even without a save. */
export const RECHECK_MS = 15 * 60 * 1000;
/** Remote changes per run; a first sync of a busy calendar spreads over a few minutes. */
const CHANGES_PER_RUN = 150;
/** Stop a run after this many failed items (the next run retries them). */
const MAX_FAILURES = 10;

export const defaultFetch: FetchLike = (url, init) => fetch(url, { ...init, cache: "no-store", signal: AbortSignal.timeout(30_000) });

/**
 * The one redirect URL registered with Microsoft and Google: https://app.<ROOT_DOMAIN>/api/calendar/sync/callback.
 * CALENDAR_SYNC_REDIRECT_URI overrides it.
 */
export function syncRedirectUri(requestHost: string): string {
  const override = process.env.CALENDAR_SYNC_REDIRECT_URI?.trim();
  if (override) return override;
  return buildSiteUrl({ rootDomain: process.env.ROOT_DOMAIN ?? "localhost", requestHost, site: { kind: "app" }, pathname: SYNC_CALLBACK_PATH });
}

function authSecret(): string {
  return process.env.AUTH_SECRET ?? "";
}

export function sealToken(value: string): string {
  return encryptSecret(value, authSecret(), TOKEN_PURPOSE);
}

function openToken(value: string): string {
  const plain = decryptSecret(value, authSecret(), TOKEN_PURPOSE);
  if (!plain) throw new SyncApiError("The saved sign-in cannot be read (AUTH_SECRET changed?). Connect the calendar again.", 401, true);
  return plain;
}

export type ConnectionRow = NonNullable<Awaited<ReturnType<ReturnType<typeof tenantDb>["calendarSyncConnection"]["findFirst"]>>>;

/** The fields pages show: never a token. */
export type ConnectionView = {
  id: string;
  userId: string;
  provider: SyncProvider;
  accountEmail: string;
  calendarId: string | null;
  calendarName: string | null;
  allBrands: boolean;
  brandIds: string[];
  status: string;
  lastSyncedAt: Date | null;
  lastError: string | null;
  lastCounts: { created?: number; updated?: number; deleted?: number; failed?: number; deferred?: number } | null;
  createdAt: Date;
};

const VIEW = { id: true, userId: true, provider: true, accountEmail: true, calendarId: true, calendarName: true, allBrands: true, brandIds: true, status: true, lastSyncedAt: true, lastError: true, lastCounts: true, createdAt: true } as const;

/** Connections of one person, or of the whole organization (admins: userId null). */
export async function listConnections(organizationId: string, userId: string | null): Promise<ConnectionView[]> {
  const rows = await tenantDb(organizationId).calendarSyncConnection.findMany({ where: userId ? { userId } : {}, select: VIEW, orderBy: { createdAt: "asc" }, take: 200 });
  return rows.map((r) => ({ ...r, provider: r.provider as SyncProvider, lastCounts: (r.lastCounts as ConnectionView["lastCounts"]) ?? null }));
}

export async function findConnection(organizationId: string, id: string) {
  return tenantDb(organizationId).calendarSyncConnection.findFirst({ where: { id } });
}

/** Save a sign-in from the OAuth callback. A reconnect of the same account refreshes its connections' tokens. */
export async function saveConnection(input: { organizationId: string; userId: string; provider: SyncProvider; email: string; tokens: TokenSet }): Promise<{ id: string; reconnected: number } | { error: string }> {
  const db = tenantDb(input.organizationId);
  const email = input.email.trim().toLowerCase();
  const existing = await db.calendarSyncConnection.findMany({ where: { userId: input.userId, provider: input.provider, accountEmail: email }, select: { id: true, calendarId: true } });
  const tokenData = {
    accessTokenEnc: sealToken(input.tokens.accessToken),
    tokenExpiresAt: input.tokens.expiresAt,
    ...(input.tokens.refreshToken ? { refreshTokenEnc: sealToken(input.tokens.refreshToken) } : {}),
  };
  if (existing.length) {
    for (const row of existing) {
      await db.calendarSyncConnection.updateMany({
        where: { id: row.id },
        data: { ...tokenData, lastError: null, status: row.calendarId ? "active" : "choose_calendar", syncRequestedAt: new Date() },
      });
      await appendOrgAudit(input.organizationId, { actorId: input.userId, action: "calendar.sync.reconnected", targetType: "calendar_sync_connection", targetId: row.id, metadata: { provider: input.provider } });
    }
    return { id: existing[0]!.id, reconnected: existing.length };
  }
  if (!input.tokens.refreshToken) return { error: "The sign-in did not allow offline access. Remove PubCommand from your account's connected apps and connect again." };
  const row = await db.calendarSyncConnection.create({
    data: { organizationId: input.organizationId, userId: input.userId, provider: input.provider, accountEmail: email, refreshTokenEnc: sealToken(input.tokens.refreshToken), accessTokenEnc: tokenData.accessTokenEnc, tokenExpiresAt: tokenData.tokenExpiresAt },
    select: { id: true },
  });
  await appendOrgAudit(input.organizationId, { actorId: input.userId, action: "calendar.sync.connected", targetType: "calendar_sync_connection", targetId: row.id, metadata: { provider: input.provider } });
  return { id: row.id, reconnected: 0 };
}

/** A fresh access token (refreshed and saved when it is about to expire). */
export async function accessTokenFor(connection: ConnectionRow, fetchImpl: FetchLike = defaultFetch): Promise<string> {
  if (connection.accessTokenEnc && connection.tokenExpiresAt && connection.tokenExpiresAt.getTime() - Date.now() > 120_000) return openToken(connection.accessTokenEnc);
  const provider = connection.provider as SyncProvider;
  const env = providerEnv(provider, process.env);
  if (!env) throw new SyncApiError(`${provider === "microsoft" ? "Microsoft 365" : "Google"} calendar sync is not set up on this server yet.`, 503);
  const tokens = await refreshTokens(fetchImpl, provider, env, openToken(connection.refreshTokenEnc));
  await tenantDb(connection.organizationId).calendarSyncConnection.updateMany({
    where: { id: connection.id },
    data: { accessTokenEnc: sealToken(tokens.accessToken), tokenExpiresAt: tokens.expiresAt, ...(tokens.refreshToken ? { refreshTokenEnc: sealToken(tokens.refreshToken) } : {}) },
  });
  return tokens.accessToken;
}

/** The calendars a connection's account may add events to (for the picker). */
export async function remoteCalendars(connection: ConnectionRow, fetchImpl: FetchLike = defaultFetch) {
  const token = await accessTokenFor(connection, fetchImpl);
  return calendarClient(fetchImpl, connection.provider as SyncProvider, token).listCalendars();
}

/** Ask every live connection of the organization to sync (a Calendar save). The job picks it up within a minute. */
export async function requestCalendarSync(organizationId: string): Promise<number> {
  const { count } = await tenantDb(organizationId).calendarSyncConnection.updateMany({ where: { status: "active" }, data: { syncRequestedAt: new Date() } });
  return count;
}

/** Disconnect: revoke the grant where the provider allows it, then delete the tokens and the item map. */
export async function disconnect(input: { organizationId: string; actorId: string; connection: ConnectionRow; fetchImpl?: FetchLike }): Promise<void> {
  const provider = input.connection.provider as SyncProvider;
  try {
    await revokeGrant(input.fetchImpl ?? defaultFetch, provider, openToken(input.connection.refreshTokenEnc));
  } catch {
    // An unreadable token cannot be revoked; deleting it is what remains.
  }
  await tenantDb(input.organizationId).calendarSyncConnection.deleteMany({ where: { id: input.connection.id } });
  await appendOrgAudit(input.organizationId, {
    actorId: input.actorId,
    action: "calendar.sync.disconnected",
    targetType: "calendar_sync_connection",
    targetId: input.connection.id,
    metadata: { provider, ownConnection: input.connection.userId === input.actorId },
  });
}

/** Active connections due for a run (asked for since the last run, or not checked for RECHECK_MS). All organizations. */
export async function dueConnections(now = new Date()): Promise<{ id: string; organizationId: string }[]> {
  const rows = await rawPrisma().$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.bypass_rls', 'on', true)`;
    return tx.calendarSyncConnection.findMany({ where: { status: "active" }, select: { id: true, organizationId: true, syncRequestedAt: true, lastSyncedAt: true }, take: 2000 });
  });
  return rows
    .filter((r) => !r.lastSyncedAt || (r.syncRequestedAt && r.syncRequestedAt > r.lastSyncedAt) || now.getTime() - r.lastSyncedAt.getTime() >= RECHECK_MS)
    .map((r) => ({ id: r.id, organizationId: r.organizationId }));
}

export type RunResult = { created: number; updated: number; deleted: number; failed: number; deferred: number; error: string | null; skipped?: string };

/** One sync run of one connection. Never throws; the outcome is saved on the connection. */
export async function runConnectionSync(organizationId: string, connectionId: string, options: { fetchImpl?: FetchLike; now?: Date } = {}): Promise<RunResult> {
  const fetchImpl = options.fetchImpl ?? defaultFetch;
  const startedAt = options.now ?? new Date();
  const db = tenantDb(organizationId);
  const counts: RunResult = { created: 0, updated: 0, deleted: 0, failed: 0, deferred: 0, error: null };
  const claimed = await db.calendarSyncConnection.updateMany({
    where: { id: connectionId, status: "active", calendarId: { not: null }, OR: [{ syncStartedAt: null }, { syncStartedAt: { lt: new Date(startedAt.getTime() - STALE_RUN_MS) } }] },
    data: { syncStartedAt: startedAt },
  });
  if (!claimed.count) return { ...counts, skipped: "not active or already running" };
  const connection = (await findConnection(organizationId, connectionId))!;
  const calendarId = connection.calendarId!;
  let status = "active";
  let dropAccessToken = false;
  try {
    const slug = await organizationSlug(organizationId);
    if (!slug) throw new SyncApiError("The organization is suspended.", 403);
    const readable = await readableBrands(organizationId, connection.userId);
    const brands = connection.allBrands ? readable : readable.filter((b) => connection.brandIds.includes(b.id));
    const window = syncWindow(startedAt);
    const entries = await loadSyncEntries(organizationId, slug, brands, window.from, window.to);
    const mappingRows = await db.calendarSyncItem.findMany({ where: { connectionId }, select: { id: true, itemKey: true, remoteId: true, contentHash: true, endsOn: true } });
    const mappings: (SyncMapping & { id: string })[] = mappingRows.map((m) => ({ ...m, endsOn: toDay(m.endsOn)! }));
    const plan = planSync(entries, mappings, window.from, CHANGES_PER_RUN);
    counts.deferred = plan.deferred;
    if (plan.creates.length || plan.updates.length || plan.deletes.length) {
      const client = calendarClient(fetchImpl, connection.provider as SyncProvider, await accessTokenFor(connection, fetchImpl));
      const idOf = new Map(mappings.map((m) => [m.itemKey, m.id]));
      const failed = (error: unknown) => {
        if (error instanceof SyncApiError && (error.reconnect || error.status === 401 || error.status === 403 || error.status === 429)) throw error;
        counts.failed += 1;
        if (!counts.error) counts.error = error instanceof Error ? error.message.slice(0, 300) : "An item could not be sent.";
        if (counts.failed >= MAX_FAILURES) throw new SyncApiError(counts.error ?? "Too many items failed.", 500);
      };
      for (const m of plan.deletes) {
        try {
          await client.deleteEvent(calendarId, m.remoteId);
          await db.calendarSyncItem.deleteMany({ where: { connectionId, itemKey: m.itemKey } });
          counts.deleted += 1;
        } catch (error) {
          failed(error);
        }
      }
      for (const { entry, remoteId } of plan.updates) {
        try {
          let id = remoteId;
          // Someone deleted it in their calendar: put it back.
          if (!(await client.updateEvent(calendarId, remoteId, entry))) id = await client.createEvent(calendarId, entry);
          await db.calendarSyncItem.updateMany({ where: { id: idOf.get(entry.key)! }, data: { remoteId: id, contentHash: contentHash(entry), endsOn: fromDay(entry.endDay)!, syncedAt: new Date() } });
          counts.updated += 1;
        } catch (error) {
          failed(error);
        }
      }
      for (const entry of plan.creates) {
        try {
          const remoteId = await client.createEvent(calendarId, entry);
          await db.calendarSyncItem.create({ data: { organizationId, connectionId, itemKey: entry.key, remoteId, contentHash: contentHash(entry), endsOn: fromDay(entry.endDay)! } });
          counts.created += 1;
        } catch (error) {
          failed(error);
        }
      }
    }
  } catch (error) {
    counts.error = error instanceof Error ? error.message.slice(0, 300) : "The sync failed.";
    // A refused access token: the next run signs in again with the refresh token.
    if (error instanceof SyncApiError && error.status === 401) dropAccessToken = true;
    if (error instanceof SyncApiError && error.reconnect) {
      status = "needs_reconnect";
      counts.error = "Access to this calendar was removed or has expired. Connect it again.";
    }
  }
  await db.calendarSyncConnection.updateMany({
    where: { id: connectionId },
    data: {
      status,
      syncStartedAt: null,
      ...(dropAccessToken ? { accessTokenEnc: null, tokenExpiresAt: null } : {}),
      // A save made during this run is newer than this stamp, so it gets its own run.
      lastSyncedAt: startedAt,
      lastError: counts.error,
      lastCounts: { created: counts.created, updated: counts.updated, deleted: counts.deleted, failed: counts.failed, deferred: counts.deferred } as Prisma.InputJsonValue,
      // Items left over: run again next minute.
      ...(counts.deferred ? { syncRequestedAt: new Date(startedAt.getTime() + 1) } : {}),
    },
  });
  return counts;
}
