"use server";

import { can } from "@pubcommand/core";
import { after } from "next/server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { assertAgentMay } from "@/lib/auth";
import { currentRequest } from "@/lib/request";
import { authUrl, pkcePair, providerEnv, signSyncState, SYNC_PROVIDERS, verifySyncState, type SyncProvider } from "../../../../../../modules/editorial/sync-providers";
import { calendarAction, field, UUID, withMessage, type CalendarCtx } from "../context";
import { disconnect, requestSyncNow, runConnectionSync, setSyncTarget, syncRedirectUri, togglePause } from "./connections";
import { readableBrands } from "./entries";
import { createFeedToken, listFeedTokens, regenerateFeedToken, revokeFeedToken } from "./feed-tokens";
import { OAUTH_COOKIE, oauthCookieOptions, sealOAuthCookie } from "./oauth";

const BACK = "/editorial/sync";

export type FeedLinkState = { ok: true; url: string; webcal: string; google: string; allBrands: boolean; replaced: boolean } | { ok: false; error: string } | null;

function isAdmin(ctx: CalendarCtx): boolean {
  return can(ctx.subject, "settings.manage", { organizationId: ctx.resolved.id });
}

async function feedUrls(token: string) {
  const request = await currentRequest();
  const url = `${request.origin}/api/calendar/feed/${token}.ics`;
  const webcal = url.replace(/^https?:/, "webcal:");
  return { url, webcal, google: `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}` };
}

// ── subscribe links ─────────────────────────────────────────────────────────

/**
 * Make a subscribe link for the current brand, or for every brand the person may see ("scope=all"). One link per
 * person per choice: an existing link for the same choice is turned off. The link is shown once.
 */
export async function createFeedLinkAction(_previous: FeedLinkState, formData: FormData): Promise<FeedLinkState> {
  const ctx = await calendarAction("editorial.read", BACK);
  const allBrands = field(formData, "scope", 10) === "all";
  if (allBrands && (await readableBrands(ctx.resolved.id, ctx.actorId)).length < 2) return createFor(ctx, false);
  return createFor(ctx, allBrands);
}

async function createFor(ctx: CalendarCtx, allBrands: boolean): Promise<FeedLinkState> {
  const brandId = allBrands ? null : ctx.brand.id;
  // Replacing a link turns the old one off.
  const existing = (await listFeedTokens(ctx.resolved.id, ctx.actorId)).some((t) => t.brandId === brandId);
  if (existing) await assertAgentMay("delete", "editorial");
  const made = await createFeedToken({ organizationId: ctx.resolved.id, userId: ctx.actorId, brandId });
  return { ok: true, allBrands, replaced: made.replaced > 0, ...(await feedUrls(made.token)) };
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
  return { ok: true, allBrands: !made.brandId, replaced: true, ...(await feedUrls(made.token)) };
}

export async function revokeFeedLinkAction(formData: FormData) {
  await assertAgentMay("delete", "editorial");
  const ctx = await calendarAction("editorial.read", BACK);
  const id = field(formData, "tokenId", 40);
  const done = UUID.test(id) && (await revokeFeedToken({ organizationId: ctx.resolved.id, actorId: ctx.actorId, id, any: isAdmin(ctx) }));
  redirect(withMessage(BACK, done ? "notice" : "error", done ? "Link turned off. Calendars using it stop updating." : "That link no longer exists."));
}

// ── direct sync ─────────────────────────────────────────────────────────────

/**
 * Send the person to Microsoft or Google to allow access (OAuth with PKCE). The nonce, PKCE verifier and redirect
 * address go in a short-lived httpOnly cookie that only the callback reads, once.
 */
export async function startConnectAction(formData: FormData) {
  const ctx = await calendarAction("editorial.read", BACK);
  const provider = field(formData, "provider", 20) as SyncProvider;
  if (!SYNC_PROVIDERS.includes(provider)) redirect(withMessage(BACK, "error", "Pick Microsoft 365 or Google."));
  const env = providerEnv(provider, process.env);
  if (!env) redirect(withMessage(BACK, "error", `${provider === "microsoft" ? "Microsoft 365" : "Google"} calendar sync is not set up yet. The subscribe link works in the meantime.`));
  const secret = process.env.AUTH_SECRET ?? "";
  const request = await currentRequest();
  const state = signSyncState({ provider, organizationId: ctx.resolved.id, orgSlug: ctx.resolved.slug, userId: ctx.actorId }, secret);
  const nonce = verifySyncState(state, secret)!.nonce;
  const pkce = pkcePair();
  const redirectUri = syncRedirectUri(request.host, request.origin);
  (await cookies()).set(OAUTH_COOKIE, sealOAuthCookie({ nonce, verifier: pkce.verifier, redirectUri }, secret), oauthCookieOptions(request.origin.startsWith("https://")));
  redirect(authUrl(provider, env, { redirectUri, state, codeChallenge: pkce.challenge }));
}

/** Pick the remote calendar and the brands, and start syncing (only the person who connected it). */
export async function saveSyncTargetAction(formData: FormData) {
  const ctx = await calendarAction("editorial.read", BACK);
  const connectionId = field(formData, "connectionId", 40);
  if (!UUID.test(connectionId)) redirect(withMessage(BACK, "error", "That calendar connection no longer exists."));
  const result = await setSyncTarget({
    organizationId: ctx.resolved.id,
    actorId: ctx.actorId,
    connectionId,
    calendarId: field(formData, "calendarId", 1000),
    allBrands: formData.get("allBrands") === "1",
    brandIds: formData.getAll("brandIds").map(String),
  });
  if (!result.ok) redirect(withMessage(BACK, "error", result.error));
  const organizationId = ctx.resolved.id;
  after(() => runConnectionSync(organizationId, connectionId).then(() => undefined));
  redirect(withMessage(BACK, "notice", `Syncing to “${result.calendarName}”. The first dates appear within a minute or two.`));
}

/** "Sync now" (only the person who connected it). A back-off after errors still applies. */
export async function syncNowAction(formData: FormData) {
  const ctx = await calendarAction("editorial.read", BACK);
  const connectionId = field(formData, "connectionId", 40);
  const result = UUID.test(connectionId) ? await requestSyncNow({ organizationId: ctx.resolved.id, actorId: ctx.actorId, connectionId }) : { ok: false as const, error: "That calendar connection no longer exists." };
  if (!result.ok) redirect(withMessage(BACK, "error", result.error));
  if (result.waitUntil) redirect(withMessage(BACK, "notice", `The calendar service asked us to wait after an error. The next try is at ${result.waitUntil.toISOString().slice(11, 16)} UTC.`));
  const organizationId = ctx.resolved.id;
  after(() => runConnectionSync(organizationId, connectionId).then(() => undefined));
  redirect(withMessage(BACK, "notice", "Sync started. Refresh in a minute to see the result."));
}

/** Pause or resume a connection (the owner, or an organization admin). Nothing is sent while paused. */
export async function pauseSyncAction(formData: FormData) {
  const ctx = await calendarAction("editorial.read", BACK);
  const connectionId = field(formData, "connectionId", 40);
  const result = UUID.test(connectionId) ? await togglePause({ organizationId: ctx.resolved.id, actorId: ctx.actorId, isAdmin: isAdmin(ctx), connectionId }) : { ok: false as const, error: "That calendar connection no longer exists." };
  if (!result.ok) redirect(withMessage(BACK, "error", result.error));
  redirect(withMessage(BACK, "notice", result.paused ? "Paused. Nothing is sent until it is resumed." : "Resumed."));
}

/** Disconnect (the owner, or an organization admin): revoke access (Google) and delete the saved sign-in. */
export async function disconnectSyncAction(formData: FormData) {
  await assertAgentMay("delete", "editorial");
  const ctx = await calendarAction("editorial.read", BACK);
  const connectionId = field(formData, "connectionId", 40);
  const result = UUID.test(connectionId) ? await disconnect({ organizationId: ctx.resolved.id, actorId: ctx.actorId, isAdmin: isAdmin(ctx), connectionId }) : { ok: false as const, error: "That calendar connection no longer exists." };
  if (!result.ok) redirect(withMessage(BACK, "error", result.error));
  redirect(withMessage(BACK, "notice", `Disconnected ${result.accountEmail}. Dates already added stay in that calendar; delete them there if you no longer want them.`));
}
