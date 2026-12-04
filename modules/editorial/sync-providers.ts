/**
 * Microsoft 365 (Microsoft identity platform + Graph v1.0) and Google (OAuth 2.0 + Calendar API v3) for
 * Calendar sync. Plain fetch, injected so tests use fixtures. No SDKs.
 *
 * - Microsoft: https://learn.microsoft.com/graph/api/resources/event, /me/calendars, /me/calendars/{id}/events
 * - Google: https://developers.google.com/calendar/api/v3/reference/events, users/me/calendarList
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { googleEventBody, graphEventBody, type SyncEntry } from "./sync";

export type SyncProvider = "microsoft" | "google";
export const SYNC_PROVIDERS: readonly SyncProvider[] = ["microsoft", "google"];
export const PROVIDER_LABEL: Record<SyncProvider, string> = { microsoft: "Microsoft 365", google: "Google" };

/** The one redirect path, on the app host, registered with both Microsoft and Google. */
export const SYNC_CALLBACK_PATH = "/api/calendar/sync/callback";

export type ProviderEnv = { clientId: string; clientSecret: string; tenant: string };

/** The OAuth app of a provider, or null when its environment variables are not set (connect shows "not set up yet"). */
export function providerEnv(provider: SyncProvider, env: Record<string, string | undefined>): ProviderEnv | null {
  const prefix = provider === "microsoft" ? "MICROSOFT_CALENDAR" : "GOOGLE_CALENDAR";
  const clientId = env[`${prefix}_CLIENT_ID`]?.trim();
  const clientSecret = env[`${prefix}_CLIENT_SECRET`]?.trim();
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret, tenant: provider === "microsoft" ? env.MICROSOFT_CALENDAR_TENANT?.trim() || "common" : "" };
}

export const MICROSOFT_SCOPES = ["offline_access", "User.Read", "Calendars.ReadWrite", "Calendars.ReadWrite.Shared"];
export const GOOGLE_SCOPES = ["https://www.googleapis.com/auth/calendar.calendarlist.readonly", "https://www.googleapis.com/auth/calendar.events"];

const MS_LOGIN = "https://login.microsoftonline.com";
const GRAPH = "https://graph.microsoft.com/v1.0";
const GOOGLE_AUTH = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN = "https://oauth2.googleapis.com/token";
const GOOGLE_REVOKE = "https://oauth2.googleapis.com/revoke";
const GCAL = "https://www.googleapis.com/calendar/v3";

// ── PKCE (RFC 7636, S256) ───────────────────────────────────────────────────

export function pkcePair(): { verifier: string; challenge: string } {
  const verifier = randomBytes(48).toString("base64url");
  return { verifier, challenge: pkceChallenge(verifier) };
}

export function pkceChallenge(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}

export function authUrl(provider: SyncProvider, env: ProviderEnv, input: { redirectUri: string; state: string; codeChallenge: string }): string {
  const pkce = { code_challenge: input.codeChallenge, code_challenge_method: "S256" };
  if (provider === "microsoft") {
    const params = new URLSearchParams({
      ...pkce,
      client_id: env.clientId,
      response_type: "code",
      redirect_uri: input.redirectUri,
      response_mode: "query",
      scope: MICROSOFT_SCOPES.join(" "),
      state: input.state,
      prompt: "select_account",
    });
    return `${MS_LOGIN}/${encodeURIComponent(env.tenant)}/oauth2/v2.0/authorize?${params.toString()}`;
  }
  const params = new URLSearchParams({
    ...pkce,
    client_id: env.clientId,
    redirect_uri: input.redirectUri,
    response_type: "code",
    scope: GOOGLE_SCOPES.join(" "),
    access_type: "offline",
    // Always ask, so Google returns a refresh token on a reconnect too.
    prompt: "consent",
    include_granted_scopes: "false",
    state: input.state,
  });
  return `${GOOGLE_AUTH}?${params.toString()}`;
}

// ── signed OAuth state ──────────────────────────────────────────────────────

export type SyncState = { provider: SyncProvider; organizationId: string; orgSlug: string; userId: string; exp: number; nonce: string };

const STATE_TTL_MS = 15 * 60 * 1000;

function stateMac(secret: string, payload: string): Buffer {
  return createHmac("sha256", `calendar-sync-state:${secret}`).update(payload).digest();
}

export function signSyncState(state: Omit<SyncState, "exp" | "nonce">, secret: string, now = Date.now()): string {
  const full: SyncState = { ...state, exp: now + STATE_TTL_MS, nonce: randomBytes(9).toString("base64url") };
  const payload = Buffer.from(JSON.stringify(full)).toString("base64url");
  return `${payload}.${stateMac(secret, payload).toString("base64url")}`;
}

export function verifySyncState(token: string, secret: string, now = Date.now()): SyncState | null {
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return null;
  const expected = stateMac(secret, payload);
  const given = Buffer.from(signature, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const state = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as SyncState;
    if (typeof state.exp !== "number" || state.exp < now) return null;
    if (!SYNC_PROVIDERS.includes(state.provider)) return null;
    if (![state.organizationId, state.orgSlug, state.userId].every((v) => typeof v === "string" && v)) return null;
    return state;
  } catch {
    return null;
  }
}

// ── HTTP ────────────────────────────────────────────────────────────────────

export type FetchLike = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{
  ok: boolean;
  status: number;
  headers?: { get(name: string): string | null };
  json(): Promise<unknown>;
  text(): Promise<string>;
}>;

export class SyncApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** The connection must be connected again (the grant was revoked or expired). */
    readonly reconnect = false,
    /** Seconds the provider asked us to wait (Retry-After), if it said. */
    readonly retryAfterSeconds: number | null = null,
  ) {
    super(message);
    this.name = "SyncApiError";
  }
}

async function readError(response: { status: number; text(): Promise<string> }): Promise<string> {
  const text = await response.text().catch(() => "");
  try {
    const body = JSON.parse(text) as { error?: string | { message?: string }; error_description?: string };
    if (typeof body.error === "string") return body.error_description ? `${body.error}: ${body.error_description.split("\r\n")[0]}` : body.error;
    if (body.error?.message) return body.error.message;
  } catch {
    // not JSON
  }
  return text.slice(0, 200) || `HTTP ${response.status}`;
}

export type TokenSet = { accessToken: string; refreshToken: string | null; expiresAt: Date };

function tokenUrl(provider: SyncProvider, env: ProviderEnv): string {
  return provider === "microsoft" ? `${MS_LOGIN}/${encodeURIComponent(env.tenant)}/oauth2/v2.0/token` : GOOGLE_TOKEN;
}

async function postToken(fetchImpl: FetchLike, provider: SyncProvider, env: ProviderEnv, form: Record<string, string>, now: number): Promise<TokenSet> {
  const response = await fetchImpl(tokenUrl(provider, env), {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: env.clientId, client_secret: env.clientSecret, ...form, ...(provider === "microsoft" ? { scope: MICROSOFT_SCOPES.join(" ") } : {}) }).toString(),
  });
  if (!response.ok) {
    const reason = await readError(response);
    const revoked = /invalid_grant|interaction_required|consent_required/.test(reason);
    throw new SyncApiError(revoked ? "Access to this calendar was removed or has expired. Connect it again." : `Sign-in was refused: ${reason}`, response.status, revoked);
  }
  const body = (await response.json()) as { access_token?: string; refresh_token?: string; expires_in?: number };
  if (!body.access_token) throw new SyncApiError("No access token was returned.", 500);
  return { accessToken: body.access_token, refreshToken: body.refresh_token ?? null, expiresAt: new Date(now + Math.max(60, body.expires_in ?? 3600) * 1000) };
}

export function exchangeCode(fetchImpl: FetchLike, provider: SyncProvider, env: ProviderEnv, input: { code: string; redirectUri: string; codeVerifier: string }, now = Date.now()): Promise<TokenSet> {
  return postToken(fetchImpl, provider, env, { code: input.code, redirect_uri: input.redirectUri, grant_type: "authorization_code", code_verifier: input.codeVerifier }, now);
}

export async function refreshTokens(fetchImpl: FetchLike, provider: SyncProvider, env: ProviderEnv, refreshToken: string, now = Date.now()): Promise<TokenSet> {
  const tokens = await postToken(fetchImpl, provider, env, { refresh_token: refreshToken, grant_type: "refresh_token" }, now);
  // Microsoft rotates refresh tokens; Google keeps the old one.
  return { ...tokens, refreshToken: tokens.refreshToken ?? refreshToken };
}

/** Google: revoke the grant. Microsoft has no per-app token revoke: deleting our copy is all there is. */
export async function revokeGrant(fetchImpl: FetchLike, provider: SyncProvider, refreshToken: string): Promise<void> {
  if (provider !== "google") return;
  await fetchImpl(GOOGLE_REVOKE, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: refreshToken }).toString() }).catch(() => undefined);
}

// ── calendars and events ────────────────────────────────────────────────────

export type RemoteCalendar = { id: string; name: string; owner: string | null; primary: boolean };

export function calendarClient(fetchImpl: FetchLike, provider: SyncProvider, accessToken: string) {
  async function call<T>(method: string, url: string, body?: unknown): Promise<{ status: number; data: T | null }> {
    const response = await fetchImpl(url, {
      method,
      headers: { authorization: `Bearer ${accessToken}`, accept: "application/json", ...(body ? { "content-type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (response.status === 404 || response.status === 410) return { status: response.status, data: null };
    if (!response.ok) {
      const reason = await readError(response);
      const retry = Number(response.headers?.get("retry-after") ?? "");
      throw new SyncApiError(
        response.status === 429 ? "The calendar service asked us to slow down; a later run carries on." : `${provider === "microsoft" ? "Microsoft" : "Google"}: ${reason}`,
        response.status,
        false,
        Number.isFinite(retry) && retry > 0 ? Math.min(retry, 3600) : null,
      );
    }
    if (response.status === 204) return { status: 204, data: null };
    return { status: response.status, data: (await response.json()) as T };
  }

  const ms = (path: string) => `${GRAPH}${path}`;
  const g = (path: string) => `${GCAL}${path}`;

  return {
    /** The signed-in account's email address. */
    async accountEmail(): Promise<string> {
      if (provider === "microsoft") {
        const me = (await call<{ mail?: string | null; userPrincipalName?: string }>("GET", ms("/me?$select=mail,userPrincipalName"))).data;
        return (me?.mail || me?.userPrincipalName || "").toLowerCase();
      }
      const primary = (await call<{ id?: string }>("GET", g("/users/me/calendarList/primary"))).data;
      return (primary?.id ?? "").toLowerCase();
    },

    /** Calendars the account can add events to (its own and shared ones). */
    async listCalendars(): Promise<RemoteCalendar[]> {
      if (provider === "microsoft") {
        const out: RemoteCalendar[] = [];
        let next: string | undefined = ms("/me/calendars?$select=id,name,canEdit,owner,isDefaultCalendar&$top=100");
        for (let page = 0; next && page < 10; page++) {
          const data: { value?: { id: string; name: string; canEdit?: boolean; isDefaultCalendar?: boolean; owner?: { address?: string } }[]; "@odata.nextLink"?: string } | null = (
            await call<{ value?: { id: string; name: string; canEdit?: boolean; isDefaultCalendar?: boolean; owner?: { address?: string } }[]; "@odata.nextLink"?: string }>("GET", next)
          ).data;
          for (const c of data?.value ?? []) if (c.canEdit !== false) out.push({ id: c.id, name: c.name, owner: c.owner?.address ?? null, primary: Boolean(c.isDefaultCalendar) });
          next = data?.["@odata.nextLink"];
        }
        return out;
      }
      const out: RemoteCalendar[] = [];
      let pageToken: string | undefined;
      for (let page = 0; page < 10; page++) {
        const params = new URLSearchParams({ minAccessRole: "writer", maxResults: "250" });
        if (pageToken) params.set("pageToken", pageToken);
        const data = (await call<{ items?: { id: string; summary?: string; summaryOverride?: string; primary?: boolean }[]; nextPageToken?: string }>("GET", g(`/users/me/calendarList?${params.toString()}`))).data;
        for (const c of data?.items ?? []) out.push({ id: c.id, name: c.summaryOverride || c.summary || c.id, owner: null, primary: Boolean(c.primary) });
        pageToken = data?.nextPageToken;
        if (!pageToken) break;
      }
      return out;
    },

    /**
     * Create an event; returns its remote id. `idempotencyKey` makes a repeated create land on the same event:
     * Google gets it as the event id (an id that exists already is written over instead), Microsoft as transactionId.
     */
    async createEvent(calendarId: string, entry: SyncEntry, idempotencyKey: string): Promise<string> {
      if (provider === "google") {
        const id = googleEventId(idempotencyKey);
        const result = await call<{ id?: string }>("POST", g(`/calendars/${encodeURIComponent(calendarId)}/events`), { ...googleEventBody(entry), id }).catch(async (error: unknown) => {
          // 409: an event with this id exists (sent by an earlier run, or deleted in Google): write over it.
          if (error instanceof SyncApiError && error.status === 409) return call<{ id?: string }>("PUT", g(`/calendars/${encodeURIComponent(calendarId)}/events/${id}`), googleEventBody(entry));
          throw error;
        });
        if (!result.data?.id) throw new SyncApiError(result.status === 404 ? "The calendar was not found. Pick another calendar." : "No event id was returned.", result.status);
        return result.data.id;
      }
      const result = await call<{ id?: string }>("POST", ms(`/me/calendars/${encodeURIComponent(calendarId)}/events`), { ...graphEventBody(entry), transactionId: graphTransactionId(idempotencyKey) });
      if (!result.data?.id) throw new SyncApiError(result.status === 404 ? "The calendar was not found. Pick another calendar." : "No event id was returned.", result.status);
      return result.data.id;
    },

    /** Update an event. False when it no longer exists remotely (someone deleted it there). */
    async updateEvent(calendarId: string, remoteId: string, entry: SyncEntry): Promise<boolean> {
      const result =
        provider === "microsoft"
          ? await call("PATCH", ms(`/me/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(remoteId)}`), graphEventBody(entry))
          : await call("PUT", g(`/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(remoteId)}`), googleEventBody(entry));
      return result.status !== 404 && result.status !== 410;
    },

    /** Delete an event. An event already gone counts as deleted. */
    async deleteEvent(calendarId: string, remoteId: string): Promise<void> {
      const path = provider === "microsoft" ? ms(`/me/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(remoteId)}`) : g(`/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(remoteId)}`);
      await call("DELETE", path);
    },
  };
}

/** A Google event id from a key: lowercase hex is inside Google's allowed alphabet (a-v, 0-9), 5 to 1024 long. */
export function googleEventId(key: string): string {
  return createHash("sha256").update(`calendar-sync:${key}`).digest("hex");
}

/** A GUID-shaped Microsoft Graph transactionId from a key. */
export function graphTransactionId(key: string): string {
  const h = createHash("sha256").update(`calendar-sync:${key}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}
