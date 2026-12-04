"use server";

import { can } from "@pubcommand/core";
import { appendOrgAudit, tenantDb } from "@pubcommand/db";
import { after } from "next/server";
import { redirect } from "next/navigation";
import { assertAgentMay } from "@/lib/auth";
import { currentRequest } from "@/lib/request";
import { authUrl, providerEnv, signSyncState, SYNC_PROVIDERS, type SyncProvider } from "../../../../../../modules/editorial/sync-providers";
import { calendarAction, field, UUID, withMessage, type CalendarCtx } from "../context";
import { disconnect, findConnection, remoteCalendars, runConnectionSync, syncRedirectUri } from "./connections";
import { readableBrands } from "./entries";
import { createFeedToken, regenerateFeedToken, revokeFeedToken } from "./feed-tokens";

const BACK = "/editorial/sync";

export type FeedLinkState = { ok: true; url: string; webcal: string; allBrands: boolean } | { ok: false; error: string } | null;

function isAdmin(ctx: CalendarCtx): boolean {
  return can(ctx.subject, "settings.manage", { organizationId: ctx.resolved.id });
}

async function feedUrls(token: string) {
  const request = await currentRequest();
  const url = `${request.origin}/api/calendar/feed/${token}.ics`;
  return { url, webcal: url.replace(/^https?:/, "webcal:") };
}

// ── subscribe links ─────────────────────────────────────────────────────────

/** Make a subscribe link for this brand or for every brand the person may see. The link is shown once. */
export async function createFeedLinkAction(_previous: FeedLinkState, formData: FormData): Promise<FeedLinkState> {
  const ctx = await calendarAction("editorial.read", BACK);
  const allBrands = field(formData, "scope", 10) === "all";
  const made = await createFeedToken({ organizationId: ctx.resolved.id, userId: ctx.actorId, brandId: allBrands ? null : ctx.brand.id });
  return { ok: true, allBrands, ...(await feedUrls(made.token)) };
}

/** A new link for the same choice; the old link stops working. */
export async function regenerateFeedLinkAction(_previous: FeedLinkState, formData: FormData): Promise<FeedLinkState> {
  // It turns the old link off.
  await assertAgentMay("delete", "editorial");
  const ctx = await calendarAction("editorial.read", BACK);
  const id = field(formData, "tokenId", 40);
  if (!UUID.test(id)) return { ok: false, error: "That link no longer exists." };
  const made = await regenerateFeedToken({ organizationId: ctx.resolved.id, userId: ctx.actorId, id });
  if (!made) return { ok: false, error: "That link no longer exists." };
  const row = await tenantDb(ctx.resolved.id).calendarFeedToken.findFirst({ where: { id: made.id }, select: { brandId: true } });
  return { ok: true, allBrands: !row?.brandId, ...(await feedUrls(made.token)) };
}

export async function revokeFeedLinkAction(formData: FormData) {
  await assertAgentMay("delete", "editorial");
  const ctx = await calendarAction("editorial.read", BACK);
  const id = field(formData, "tokenId", 40);
  const done = UUID.test(id) && (await revokeFeedToken({ organizationId: ctx.resolved.id, actorId: ctx.actorId, id, any: isAdmin(ctx) }));
  redirect(withMessage(BACK, done ? "notice" : "error", done ? "Link turned off. Calendars using it stop updating." : "That link no longer exists."));
}

// ── direct sync ─────────────────────────────────────────────────────────────

/** Send the person to Microsoft or Google to allow access; they come back to /api/calendar/sync/callback. */
export async function startConnectAction(formData: FormData) {
  const ctx = await calendarAction("editorial.read", BACK);
  const provider = field(formData, "provider", 20) as SyncProvider;
  if (!SYNC_PROVIDERS.includes(provider)) redirect(withMessage(BACK, "error", "Pick Microsoft 365 or Google."));
  const env = providerEnv(provider, process.env);
  if (!env) redirect(withMessage(BACK, "error", `${provider === "microsoft" ? "Microsoft 365" : "Google"} calendar sync is not set up yet. The subscribe link works in the meantime.`));
  const secret = process.env.AUTH_SECRET ?? "";
  const request = await currentRequest();
  const state = signSyncState({ provider, organizationId: ctx.resolved.id, orgSlug: ctx.resolved.slug, userId: ctx.actorId }, secret);
  redirect(authUrl(provider, env, { redirectUri: syncRedirectUri(request.host), state }));
}

/** A connection the person may manage: their own, or any in the organization for an admin. */
async function manageable(ctx: CalendarCtx, id: string) {
  const connection = UUID.test(id) ? await findConnection(ctx.resolved.id, id) : null;
  if (!connection || (connection.userId !== ctx.actorId && !isAdmin(ctx))) redirect(withMessage(BACK, "error", "That calendar connection no longer exists."));
  return connection;
}

/** Pick the remote calendar and the brands, and start syncing. */
export async function saveSyncTargetAction(formData: FormData) {
  const ctx = await calendarAction("editorial.read", BACK);
  const connection = await manageable(ctx, field(formData, "connectionId", 40));
  const calendarId = field(formData, "calendarId", 1000);
  let calendars: Awaited<ReturnType<typeof remoteCalendars>>;
  try {
    calendars = await remoteCalendars(connection);
  } catch (error) {
    redirect(withMessage(BACK, "error", error instanceof Error ? error.message : "The calendars could not be read."));
  }
  const target = calendars.find((c) => c.id === calendarId);
  if (!target) redirect(withMessage(BACK, "error", "Pick a calendar from the list."));
  // Brands: only those the connection's owner may see.
  const readable = await readableBrands(ctx.resolved.id, connection.userId);
  const allBrands = formData.get("allBrands") === "1";
  const brandIds = allBrands ? [] : [...new Set(formData.getAll("brandIds").map(String))].filter((id) => readable.some((b) => b.id === id));
  if (!allBrands && !brandIds.length) redirect(withMessage(BACK, "error", "Pick at least one brand, or All brands."));
  const db = tenantDb(ctx.resolved.id);
  // A different calendar starts fresh: what was sent to the old one stays there.
  if (connection.calendarId && connection.calendarId !== target.id) await db.calendarSyncItem.deleteMany({ where: { connectionId: connection.id } });
  await db.calendarSyncConnection.updateMany({
    where: { id: connection.id },
    data: { calendarId: target.id, calendarName: target.name.slice(0, 200), allBrands, brandIds, status: "active", lastError: null, syncRequestedAt: new Date() },
  });
  await appendOrgAudit(ctx.resolved.id, {
    actorId: ctx.actorId,
    action: "calendar.sync.updated",
    targetType: "calendar_sync_connection",
    targetId: connection.id,
    metadata: { provider: connection.provider, allBrands, brandIds, calendarChanged: connection.calendarId !== target.id },
  });
  const organizationId = ctx.resolved.id;
  after(() => runConnectionSync(organizationId, connection.id).then(() => undefined));
  redirect(withMessage(BACK, "notice", `Syncing to “${target.name}”. The first dates appear within a minute or two.`));
}

export async function syncNowAction(formData: FormData) {
  const ctx = await calendarAction("editorial.read", BACK);
  const connection = await manageable(ctx, field(formData, "connectionId", 40));
  if (connection.status !== "active") redirect(withMessage(BACK, "error", "Pick a calendar first, or connect again."));
  await tenantDb(ctx.resolved.id).calendarSyncConnection.updateMany({ where: { id: connection.id }, data: { syncRequestedAt: new Date() } });
  const organizationId = ctx.resolved.id;
  after(() => runConnectionSync(organizationId, connection.id).then(() => undefined));
  redirect(withMessage(BACK, "notice", "Sync started. Refresh in a minute to see the result."));
}

/** Pause or resume a connection (nothing is sent while paused). */
export async function pauseSyncAction(formData: FormData) {
  const ctx = await calendarAction("editorial.read", BACK);
  const connection = await manageable(ctx, field(formData, "connectionId", 40));
  const pause = connection.status === "active";
  if (!pause && !connection.calendarId) redirect(withMessage(BACK, "error", "Pick a calendar first."));
  await tenantDb(ctx.resolved.id).calendarSyncConnection.updateMany({ where: { id: connection.id }, data: { status: pause ? "paused" : "active", syncRequestedAt: new Date() } });
  await appendOrgAudit(ctx.resolved.id, { actorId: ctx.actorId, action: pause ? "calendar.sync.paused" : "calendar.sync.resumed", targetType: "calendar_sync_connection", targetId: connection.id });
  redirect(withMessage(BACK, "notice", pause ? "Paused. Nothing is sent until you resume." : "Resumed."));
}

/** Disconnect: revoke access (Google) and delete the saved sign-in. Dates already sent stay in that calendar. */
export async function disconnectSyncAction(formData: FormData) {
  await assertAgentMay("delete", "editorial");
  const ctx = await calendarAction("editorial.read", BACK);
  const connection = await manageable(ctx, field(formData, "connectionId", 40));
  await disconnect({ organizationId: ctx.resolved.id, actorId: ctx.actorId, connection });
  redirect(withMessage(BACK, "notice", `Disconnected ${connection.accountEmail}. Dates already added stay in that calendar; delete them there if you no longer want them.`));
}

