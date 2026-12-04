import { buildSiteUrl } from "@pubcommand/core";
import { cookies } from "next/headers";
import { defaultFetch, saveConnection } from "@/features/calendar/sync/connections";
import { readableBrands } from "@/features/calendar/sync/entries";
import { OAUTH_COOKIE, oauthCookieOptions, openOAuthCookie, useNonceOnce } from "@/features/calendar/sync/oauth";
import { readSession, rootDomain } from "@/lib/auth";
import { calendarClient, exchangeCode, providerEnv, PROVIDER_LABEL, verifySyncState } from "../../../../../../../../modules/editorial/sync-providers";

export const dynamic = "force-dynamic";

function plain(message: string, status = 400) {
  return new Response(message, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
}

/**
 * Microsoft and Google send the browser here after the person allows calendar access. One URL on the app host
 * for every organization (register it with both): the signed state says which organization and person started.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const host = (request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? url.host).split(",")[0]!.trim();
  const secret = process.env.AUTH_SECRET ?? "";
  const state = verifySyncState(url.searchParams.get("state") ?? "", secret);
  // The cookie set when Connect was pressed: it must match this state, and it works once.
  const jar = await cookies();
  const pending = openOAuthCookie(jar.get(OAUTH_COOKIE)?.value, secret);
  jar.set(OAUTH_COOKIE, "", oauthCookieOptions(url.protocol === "https:" || process.env.NODE_ENV === "production", 0));
  if (!state || !pending || pending.nonce !== state.nonce || !useNonceOnce(state.nonce)) return plain("This calendar connection link has expired or is not valid. Go back to Calendar → Sync and press Connect again.");

  const back = (flash: { error?: string; notice?: string }) =>
    Response.redirect(
      buildSiteUrl({ rootDomain: rootDomain(), requestHost: host, site: { kind: "org", slug: state.orgSlug }, pathname: "/editorial/sync", search: `?${new URLSearchParams(flash as Record<string, string>).toString()}` }),
      303,
    );
  const label = PROVIDER_LABEL[state.provider];

  const providerError = url.searchParams.get("error");
  if (providerError) return back({ error: providerError === "access_denied" ? `${label} calendar was not connected: access was declined.` : `${label} returned an error: ${url.searchParams.get("error_description")?.split("\n")[0] ?? providerError}` });
  const code = url.searchParams.get("code");
  if (!code) return back({ error: `${label} did not return a code. Try connecting again.` });

  // The person who started the connection must be the one finishing it, always. (Without a shared cookie domain,
  // locally, the provider comes back to the host that started, so the session cookie is there.)
  const { user } = await readSession();
  if (!user || user.id !== state.userId) return back({ error: "Sign in as the person who started the connection, then try again." });
  if (!(await readableBrands(state.organizationId, state.userId)).length) return back({ error: "You no longer have access to the Calendar." });

  const env = providerEnv(state.provider, process.env);
  if (!env) return back({ error: `${label} calendar sync is not set up yet.` });
  try {
    const tokens = await exchangeCode(defaultFetch, state.provider, env, { code, redirectUri: pending.redirectUri, codeVerifier: pending.verifier });
    const email = await calendarClient(defaultFetch, state.provider, tokens.accessToken).accountEmail();
    if (!email) return back({ error: `${label} did not say which account was connected. Try again.` });
    const saved = await saveConnection({ organizationId: state.organizationId, userId: state.userId, provider: state.provider, email, tokens });
    if ("error" in saved) return back({ error: saved.error });
    return back({ notice: saved.reconnected ? `${email} reconnected.` : `${email} connected. Now pick the calendar and brands to sync.` });
  } catch (error) {
    return back({ error: error instanceof Error ? error.message : `Connecting ${label} failed.` });
  }
}
