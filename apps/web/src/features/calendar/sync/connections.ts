import { cookieDomain, decryptSecret, encryptSecret } from "@pubcommand/auth";
import { buildSiteUrl } from "@pubcommand/core";
import { appendOrgAudit, rawPrisma, tenantDb, withOrgContext, type CalendarGrant, type Prisma } from "@pubcommand/db";
import { fromDay, toDay } from "../../../../../../modules/editorial/dates";
import { planSync, contentHash, type SyncMapping } from "../../../../../../modules/editorial/sync";
import { calendarClient, providerEnv, refreshTokens, revokeGrant, SYNC_CALLBACK_PATH, SyncApiError, type FetchLike, type RemoteCalendar, type SyncProvider, type TokenSet } from "../../../../../../modules/editorial/sync-providers";
import { loadSyncEntries, organizationSlug, readableBrands, syncWindow } from "./entries";

/**
 * Direct sync to a Microsoft 365 or Google calendar. A connection belongs to the person who connected it and
 * syncs the brands they picked, limited to what they may see now. Only that person uses its sign-in (lists
 * calendars, picks one, picks brands, Sync now); an organization admin may only pause or disconnect it.
 *
 * Each run compares what should be in the remote calendar with calendar_sync_items (what was sent before) and
 * creates, updates or deletes remote events. Saves in the Calendar ask for a run (sync_requested_at); the
 * editorial.calendar-sync job runs every minute and re-checks every connection every 15 minutes. A run is
 * claimed (sync_started_at), stops after RUN_BUDGET_MS, and writes each item only while it still holds the claim
 * on the same calendar, so a pause or a calendar change during a run is never undone. Errors back off
 * (retry_after, honouring Retry-After). Tokens are encrypted with AUTH_SECRET and never leave the server.
 */

const TOKEN_PURPOSE = "calendar-sync-token";
/** A run stops starting new work after this long (the rest waits for the next run). */
const RUN_BUDGET_MS = 4 * 60 * 1000;
/** A claim older than this is taken over: longer than a run's budget plus one request's timeout, so runs never overlap. */
const STALE_RUN_MS = 10 * 60 * 1000;
/** Every connection is re-checked this often even without a save. */
export const RECHECK_MS = 15 * 60 * 1000;
/** Remote changes per run; a first sync of a busy calendar spreads over a few minutes. */
const CHANGES_PER_RUN = 150;
/** Stop a run after this many failed items (the next run retries them). */
const MAX_FAILURES = 10;
const MAX_BACKOFF_MINUTES = 60;

export const defaultFetch: FetchLike = (url, init) => fetch(url, { ...init, cache: "no-store", signal: AbortSignal.timeout(30_000) });

/**
 * The one redirect URL registered with Microsoft and Google: https://app.<ROOT_DOMAIN>/api/calendar/sync/callback.
 * CALENDAR_SYNC_REDIRECT_URI overrides it.
 */
export function syncRedirectUri(requestHost: string, requestOrigin?: string): string {
  const override = process.env.CALENDAR_SYNC_REDIRECT_URI?.trim();
  if (override) return override;
  // Without a shared cookie domain (local development) the sign-in cookie lives on the host that started, so the
  // provider must come back to that same host for the callback to see who is signed in.
  if (requestOrigin && !cookieDomain(process.env.ROOT_DOMAIN ?? "")) return `${requestOrigin}${SYNC_CALLBACK_PATH}`;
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
  retryAfter: Date | null;
  createdAt: Date;
};

export function toView(r: ConnectionRow): ConnectionView {
  return {
    id: r.id,
    userId: r.userId,
    provider: r.provider as SyncProvider,
    accountEmail: r.accountEmail,
    calendarId: r.calendarId,
    calendarName: r.calendarName,
    allBrands: r.allBrands,
    brandIds: r.brandIds,
    status: r.status,
    lastSyncedAt: r.lastSyncedAt,
    lastError: r.lastError,
    lastCounts: (r.lastCounts as ConnectionView["lastCounts"]) ?? null,
    retryAfter: r.retryAfter,
    createdAt: r.createdAt,
  };
}

/** Connection rows of one person, or of the whole organization (admins: userId null). Server only: they hold tokens. */
export async function listConnectionRows(organizationId: string, userId: string | null): Promise<ConnectionRow[]> {
  return tenantDb(organizationId).calendarSyncConnection.findMany({ where: userId ? { userId } : {}, orderBy: { createdAt: "asc" }, take: 200 });
}

export async function findConnection(organizationId: string, id: string) {
  return tenantDb(organizationId).calendarSyncConnection.findFirst({ where: { id } });
}

// ── who may do what ─────────────────────────────────────────────────────────

/** "target", "calendars" and "sync" use the owner's Microsoft / Google sign-in: only the owner. */
export type ConnectionAction = "pause" | "disconnect" | "target" | "calendars" | "sync";

export function mayActOn(connection: { userId: string }, actorId: string, isAdmin: boolean, action: ConnectionAction): boolean {
  if (connection.userId === actorId) return true;
  return isAdmin && (action === "pause" || action === "disconnect");
}

export const NOT_YOURS = "Only the person who connected this calendar can do that. You can pause or disconnect it.";

// ── connect, change, pause, disconnect ──────────────────────────────────────

/** Save a sign-in from the OAuth callback. A reconnect of the same account refreshes its connections' tokens. */
export async function saveConnection(input: { organizationId: string; userId: string; provider: SyncProvider; email: string; tokens: TokenSet }): Promise<{ id: string; reconnected: number } | { error: string }> {
  const db = tenantDb(input.organizationId);
  const email = input.email.trim().toLowerCase();
  const existing = await db.calendarSyncConnection.findMany({ where: { userId: input.userId, provider: input.provider, accountEmail: email }, select: { id: true, calendarId: true, status: true } });
  const tokenData = {
    accessTokenEnc: sealToken(input.tokens.accessToken),
    tokenExpiresAt: input.tokens.expiresAt,
    ...(input.tokens.refreshToken ? { refreshTokenEnc: sealToken(input.tokens.refreshToken) } : {}),
  };
  if (existing.length) {
    for (const row of existing) {
      // A paused connection stays paused; one that needed a new sign-in goes back to work.
      const status = row.status === "paused" ? "paused" : row.calendarId ? "active" : "choose_calendar";
      await db.calendarSyncConnection.updateMany({
        where: { id: row.id },
        data: { ...tokenData, lastError: null, status, failureCount: 0, retryAfter: null, syncRequestedAt: new Date() },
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
async function accessTokenFor(connection: ConnectionRow, fetchImpl: FetchLike): Promise<string> {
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

/** The calendars the owner's account may add events to (for the picker). Only the owner: it uses their sign-in. */
export async function remoteCalendars(connection: ConnectionRow, actorId: string, fetchImpl: FetchLike = defaultFetch): Promise<RemoteCalendar[]> {
  if (!mayActOn(connection, actorId, false, "calendars")) throw new Error(NOT_YOURS);
  const token = await accessTokenFor(connection, fetchImpl);
  return calendarClient(fetchImpl, connection.provider as SyncProvider, token).listCalendars();
}

/** Pick the remote calendar and brands (owner only). A different calendar starts fresh. */
export async function setSyncTarget(input: {
  organizationId: string;
  actorId: string;
  connectionId: string;
  calendarId: string;
  allBrands: boolean;
  brandIds: string[];
  fetchImpl?: FetchLike;
}): Promise<{ ok: true; calendarName: string } | { ok: false; error: string }> {
  const connection = await findConnection(input.organizationId, input.connectionId);
  if (!connection) return { ok: false, error: "That calendar connection no longer exists." };
  if (!mayActOn(connection, input.actorId, false, "target")) return { ok: false, error: NOT_YOURS };
  let calendars: RemoteCalendar[];
  try {
    calendars = await remoteCalendars(connection, input.actorId, input.fetchImpl);
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "The calendars could not be read." };
  }
  const target = calendars.find((c) => c.id === input.calendarId);
  if (!target) return { ok: false, error: "Pick a calendar from the list." };
  const readable = await readableBrands(input.organizationId, connection.userId);
  const brandIds = input.allBrands ? [] : [...new Set(input.brandIds)].filter((id) => readable.some((b) => b.id === id));
  if (!input.allBrands && !brandIds.length) return { ok: false, error: "Pick at least one brand, or All brands." };
  const changed = connection.calendarId !== target.id;
  const db = tenantDb(input.organizationId);
  // The connection first (a running run loses its claim and writes nothing more), then the old calendar's item map:
  // what was sent there stays there.
  await db.calendarSyncConnection.updateMany({
    where: { id: connection.id },
    data: {
      calendarId: target.id,
      calendarName: target.name.slice(0, 200),
      allBrands: input.allBrands,
      brandIds,
      status: connection.status === "paused" ? "paused" : "active",
      lastError: null,
      failureCount: 0,
      retryAfter: null,
      syncRequestedAt: new Date(),
      ...(changed ? { syncStartedAt: null } : {}),
    },
  });
  if (changed && connection.calendarId) await db.calendarSyncItem.deleteMany({ where: { connectionId: connection.id } });
  await appendOrgAudit(input.organizationId, {
    actorId: input.actorId,
    action: "calendar.sync.updated",
    targetType: "calendar_sync_connection",
    targetId: connection.id,
    metadata: { provider: connection.provider, allBrands: input.allBrands, brandIds, calendarChanged: changed },
  });
  return { ok: true, calendarName: target.name };
}

/** "Sync now" (owner only). It still waits out a back-off. */
export async function requestSyncNow(input: { organizationId: string; actorId: string; connectionId: string }): Promise<{ ok: true; waitUntil: Date | null } | { ok: false; error: string }> {
  const connection = await findConnection(input.organizationId, input.connectionId);
  if (!connection) return { ok: false, error: "That calendar connection no longer exists." };
  if (!mayActOn(connection, input.actorId, false, "sync")) return { ok: false, error: NOT_YOURS };
  if (connection.status !== "active") return { ok: false, error: "Pick a calendar first, resume it, or connect again." };
  await tenantDb(input.organizationId).calendarSyncConnection.updateMany({ where: { id: connection.id }, data: { syncRequestedAt: new Date() } });
  return { ok: true, waitUntil: connection.retryAfter && connection.retryAfter > new Date() ? connection.retryAfter : null };
}

/** Pause or resume (the owner, or an organization admin). */
export async function togglePause(input: { organizationId: string; actorId: string; isAdmin: boolean; connectionId: string }): Promise<{ ok: true; paused: boolean } | { ok: false; error: string }> {
  const connection = await findConnection(input.organizationId, input.connectionId);
  if (!connection) return { ok: false, error: "That calendar connection no longer exists." };
  if (!mayActOn(connection, input.actorId, input.isAdmin, "pause")) return { ok: false, error: NOT_YOURS };
  const pause = connection.status === "active" || connection.status === "choose_calendar";
  if (!pause && connection.status !== "paused") return { ok: false, error: "Connect it again first." };
  if (!pause && !connection.calendarId) return { ok: false, error: "Pick a calendar first." };
  await tenantDb(input.organizationId).calendarSyncConnection.updateMany({ where: { id: connection.id }, data: { status: pause ? "paused" : "active", syncRequestedAt: new Date() } });
  await appendOrgAudit(input.organizationId, { actorId: input.actorId, action: pause ? "calendar.sync.paused" : "calendar.sync.resumed", targetType: "calendar_sync_connection", targetId: connection.id });
  return { ok: true, paused: pause };
}

/** Revoke grants with the provider where it allows it (Google). Best effort: never throws. */
export async function revokeCalendarGrants(grants: CalendarGrant[], fetchImpl: FetchLike = defaultFetch): Promise<void> {
  for (const grant of grants) {
    try {
      await revokeGrant(fetchImpl, grant.provider as SyncProvider, openToken(grant.refreshTokenEnc));
    } catch {
      // An unreadable token cannot be revoked; it is deleted already.
    }
  }
}

/** Disconnect (the owner, or an organization admin): revoke the grant where possible, delete tokens and the item map. */
export async function disconnect(input: { organizationId: string; actorId: string; isAdmin: boolean; connectionId: string; fetchImpl?: FetchLike }): Promise<{ ok: true; accountEmail: string } | { ok: false; error: string }> {
  const connection = await findConnection(input.organizationId, input.connectionId);
  if (!connection) return { ok: false, error: "That calendar connection no longer exists." };
  if (!mayActOn(connection, input.actorId, input.isAdmin, "disconnect")) return { ok: false, error: NOT_YOURS };
  const provider = connection.provider as SyncProvider;
  await revokeCalendarGrants([{ provider, refreshTokenEnc: connection.refreshTokenEnc }], input.fetchImpl);
  await tenantDb(input.organizationId).calendarSyncConnection.deleteMany({ where: { id: connection.id } });
  await appendOrgAudit(input.organizationId, {
    actorId: input.actorId,
    action: "calendar.sync.disconnected",
    targetType: "calendar_sync_connection",
    targetId: connection.id,
    metadata: { provider, ownConnection: connection.userId === input.actorId },
  });
  return { ok: true, accountEmail: connection.accountEmail };
}

// ── runs ────────────────────────────────────────────────────────────────────

/** Ask every live connection of the organization to sync (a Calendar save). Back-offs still apply. */
export async function requestCalendarSync(organizationId: string): Promise<number> {
  const { count } = await tenantDb(organizationId).calendarSyncConnection.updateMany({ where: { status: "active" }, data: { syncRequestedAt: new Date() } });
  return count;
}

/** Timestamp parameter for raw SQL against TIMESTAMP(3) columns (stored as UTC). */
function sqlTime(date: Date): string {
  return date.toISOString().replace("Z", "");
}

/**
 * Active connections due for a run, across organizations: asked for since the last run, never run, or not checked
 * for RECHECK_MS, and not backing off. Least recently synced first. Filtered in SQL so idle minutes cost one query.
 */
export async function dueConnections(now = new Date(), limit = 500): Promise<{ id: string; organizationId: string }[]> {
  const nowAt = sqlTime(now);
  const recheckBefore = sqlTime(new Date(now.getTime() - RECHECK_MS));
  const rows = await rawPrisma().$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.bypass_rls', 'on', true)`;
    return tx.$queryRaw<{ id: string; organization_id: string }[]>`
      SELECT id, organization_id FROM calendar_sync_connections
      WHERE status = 'active' AND calendar_id IS NOT NULL
        AND (retry_after IS NULL OR retry_after <= ${nowAt}::timestamp(3))
        AND (last_synced_at IS NULL OR sync_requested_at > last_synced_at OR last_synced_at < ${recheckBefore}::timestamp(3))
      ORDER BY last_synced_at ASC NULLS FIRST
      LIMIT ${limit}`;
  });
  return rows.map((r) => ({ id: r.id, organizationId: r.organization_id }));
}

export type RunResult = { created: number; updated: number; deleted: number; failed: number; deferred: number; error: string | null; skipped?: string };

/** Thrown inside a run when it no longer holds its claim (paused, calendar changed, taken over). */
class RunSuperseded extends Error {}

function backoffMinutes(failures: number, retryAfterSeconds: number | null): number {
  const exponential = Math.min(MAX_BACKOFF_MINUTES, 2 ** Math.max(0, failures - 1));
  return Math.max(exponential, retryAfterSeconds ? Math.ceil(retryAfterSeconds / 60) : 0);
}

/** One sync run of one connection. Never throws; the outcome is saved on the connection. */
export async function runConnectionSync(organizationId: string, connectionId: string, options: { fetchImpl?: FetchLike; now?: Date } = {}): Promise<RunResult> {
  const fetchImpl = options.fetchImpl ?? defaultFetch;
  const startedAt = options.now ?? new Date();
  const db = tenantDb(organizationId);
  const counts: RunResult = { created: 0, updated: 0, deleted: 0, failed: 0, deferred: 0, error: null };
  const claimed = await db.calendarSyncConnection.updateMany({
    where: {
      id: connectionId,
      status: "active",
      calendarId: { not: null },
      AND: [{ OR: [{ syncStartedAt: null }, { syncStartedAt: { lt: new Date(startedAt.getTime() - STALE_RUN_MS) } }] }, { OR: [{ retryAfter: null }, { retryAfter: { lte: startedAt } }] }],
    },
    data: { syncStartedAt: startedAt },
  });
  if (!claimed.count) return { ...counts, skipped: "not active, backing off or already running" };
  const connection = (await findConnection(organizationId, connectionId))!;
  const calendarId = connection.calendarId!;
  const ours = { id: connectionId, syncStartedAt: startedAt, calendarId };

  // The owner left the organization: send nothing, say why.
  const member = await db.membership.findFirst({ where: { userId: connection.userId, status: "ACTIVE" }, select: { id: true } });
  if (!member) {
    await db.calendarSyncConnection.updateMany({
      where: ours,
      data: { status: "paused", syncStartedAt: null, lastError: `Paused: ${connection.accountEmail} was connected by someone who is no longer a member of this organization. Disconnect it, or have a current member connect their own calendar.` },
    });
    return { ...counts, error: "owner is no longer a member", skipped: "owner left" };
  }

  // Each write happens only while this run still holds its claim on the same calendar and the connection is active
  // (row lock until the write commits: a pause or calendar change waits for it, or this write sees the change).
  const whileOurs = <T>(write: (tx: Prisma.TransactionClient) => Promise<T>) =>
    withOrgContext(rawPrisma(), organizationId, async (tx) => {
      const held = await tx.calendarSyncConnection.updateMany({ where: { ...ours, status: "active" }, data: { syncStartedAt: startedAt } });
      if (!held.count) throw new RunSuperseded();
      return write(tx);
    });
  const stillOurs = async () => {
    if (!(await db.calendarSyncConnection.count({ where: { ...ours, status: "active" } }))) throw new RunSuperseded();
  };

  let reconnect = false;
  let dropAccessToken = false;
  let retryAfterSeconds: number | null = null;
  let superseded = false;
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
    const total = plan.deletes.length + plan.updates.length + plan.creates.length;
    if (total) {
      const client = calendarClient(fetchImpl, connection.provider as SyncProvider, await accessTokenFor(connection, fetchImpl));
      const idOf = new Map(mappings.map((m) => [m.itemKey, m.id]));
      let done = 0;
      const next = async () => {
        await stillOurs();
        if (Date.now() - startedAt.getTime() > RUN_BUDGET_MS) {
          counts.deferred += total - done;
          throw new RunSuperseded();
        }
        done += 1;
      };
      const failed = (error: unknown) => {
        if (error instanceof RunSuperseded) throw error;
        if (error instanceof SyncApiError && (error.reconnect || error.status === 401 || error.status === 403 || error.status === 429 || error.status >= 500)) throw error;
        counts.failed += 1;
        if (!counts.error) counts.error = error instanceof Error ? error.message.slice(0, 300) : "An item could not be sent.";
        if (counts.failed >= MAX_FAILURES) throw new SyncApiError(counts.error ?? "Too many items failed.", 500);
      };
      for (const m of plan.deletes) {
        try {
          await next();
          await client.deleteEvent(calendarId, m.remoteId);
          await whileOurs((tx) => tx.calendarSyncItem.deleteMany({ where: { connectionId, itemKey: m.itemKey } }));
          counts.deleted += 1;
        } catch (error) {
          failed(error);
        }
      }
      for (const { entry, remoteId } of plan.updates) {
        try {
          await next();
          let id = remoteId;
          // Someone deleted it in their calendar: put it back.
          if (!(await client.updateEvent(calendarId, remoteId, entry))) id = await client.createEvent(calendarId, entry, `${connectionId}:${calendarId}:${entry.key}`);
          await whileOurs((tx) => tx.calendarSyncItem.updateMany({ where: { id: idOf.get(entry.key)! }, data: { remoteId: id, contentHash: contentHash(entry), endsOn: fromDay(entry.endDay)!, syncedAt: new Date() } }));
          counts.updated += 1;
        } catch (error) {
          failed(error);
        }
      }
      for (const entry of plan.creates) {
        try {
          await next();
          // The same key always lands on the same remote event (no duplicates if a create is repeated).
          const remoteId = await client.createEvent(calendarId, entry, `${connectionId}:${calendarId}:${entry.key}`);
          await whileOurs((tx) => tx.calendarSyncItem.create({ data: { organizationId, connectionId, itemKey: entry.key, remoteId, contentHash: contentHash(entry), endsOn: fromDay(entry.endDay)! } }));
          counts.created += 1;
        } catch (error) {
          failed(error);
        }
      }
    }
  } catch (error) {
    if (error instanceof RunSuperseded) {
      superseded = true;
    } else {
      counts.error = error instanceof Error ? error.message.slice(0, 300) : "The sync failed.";
      if (error instanceof SyncApiError) {
        retryAfterSeconds = error.retryAfterSeconds;
        // A refused access token: the next run signs in again with the refresh token.
        if (error.status === 401) dropAccessToken = true;
        if (error.reconnect) {
          reconnect = true;
          counts.error = "Access to this calendar was removed or has expired. Connect it again.";
        }
      }
    }
  }
  const ok = !counts.error;
  const failures = ok ? 0 : connection.failureCount + 1;
  // Only while this run still owns the connection on the same calendar; status is written only for "connect again",
  // so a pause made during the run stays.
  await db.calendarSyncConnection.updateMany({
    where: ours,
    data: {
      syncStartedAt: null,
      // A save made during this run is newer than this stamp, so it gets its own run.
      lastSyncedAt: startedAt,
      lastError: counts.error,
      lastCounts: { created: counts.created, updated: counts.updated, deleted: counts.deleted, failed: counts.failed, deferred: counts.deferred } as Prisma.InputJsonValue,
      failureCount: failures,
      retryAfter: ok ? null : new Date(Date.now() + backoffMinutes(failures, retryAfterSeconds) * 60_000),
      ...(reconnect ? { status: "needs_reconnect" } : {}),
      ...(dropAccessToken ? { accessTokenEnc: null, tokenExpiresAt: null } : {}),
      // Items left over: run again next minute.
      ...(counts.deferred ? { syncRequestedAt: new Date(startedAt.getTime() + 1) } : {}),
    },
  });
  return superseded ? { ...counts, skipped: counts.deferred ? "time budget used; the rest waits for the next run" : "paused or changed during the run" } : counts;
}
