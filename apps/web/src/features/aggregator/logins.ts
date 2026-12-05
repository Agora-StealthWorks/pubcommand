import { decryptSecret, encryptSecret, secretHint } from "@pubcommand/auth";
import { tenantDb } from "@pubcommand/db";
import { FetchRefused, safeFetch } from "../research/fetch";

/**
 * Saved logins for private websites. The password (or pasted cookie) is encrypted with AUTH_SECRET and the purpose
 * label below, never sent to a page, and only sent to the login's own site. A login is used for its owner's feeds,
 * and for everyone's feeds when an admin shares it with the organization.
 */
const PURPOSE = "aggregator-site-login";
export const LOGIN_METHODS = ["cookie", "form", "basic"] as const;
export type LoginMethod = (typeof LOGIN_METHODS)[number];

function authSecret(): string {
  const value = process.env.AUTH_SECRET ?? "";
  if (value.length < 16) throw new Error("AUTH_SECRET must be at least 16 characters.");
  return value;
}
export const seal = (plain: string) => encryptSecret(plain, authSecret(), PURPOSE);
export const unseal = (cipher: string | null | undefined) => (cipher ? decryptSecret(cipher, authSecret(), PURPOSE) : null);
export { secretHint };

export function loginDomain(raw: string): string | null {
  const text = raw.trim().toLowerCase();
  try {
    const host = new URL(/^https?:\/\//.test(text) ? text : `https://${text}`).hostname.replace(/^www\./, "");
    return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) ? host : null;
  } catch {
    return null;
  }
}

/** Hosts where every subdomain belongs to someone else: a login for one of these matches only that exact host. */
const SHARED_HOSTS = /(^|\.)(substack\.com|github\.io|medium\.com|wordpress\.com|blogspot\.com|beehiiv\.com|ghost\.io|tumblr\.com|netlify\.app|vercel\.app|herokuapp\.com|pages\.dev|notion\.site|wixsite\.com|squarespace\.com)$/;

/** A host belongs to a login's domain: the domain itself, or one of its subdomains unless the domain is a shared host. */
export function hostMatches(host: string, domain: string): boolean {
  const h = host.toLowerCase().replace(/^www\./, "");
  if (h === domain) return true;
  return !SHARED_HOSTS.test(domain) && h.endsWith(`.${domain}`);
}

type LoginRow = {
  id: string;
  domain: string;
  method: string;
  loginUrl: string | null;
  userField: string | null;
  passField: string | null;
  usernameCipher: string | null;
  secretCipher: string;
  sessionCipher: string | null;
};

/** Cookies from Set-Cookie headers, as one Cookie header value. */
export function cookieHeader(setCookies: readonly string[]): string {
  const jar = new Map<string, string>();
  for (const line of setCookies) {
    const pair = line.split(";")[0]?.trim();
    const eq = pair?.indexOf("=") ?? -1;
    if (pair && eq > 0) jar.set(pair.slice(0, eq), pair.slice(eq + 1));
  }
  return [...jar].map(([name, value]) => `${name}=${value}`).join("; ");
}

/** Log in with a form POST and return the session cookies. Throws FetchRefused with a readable reason. */
async function formLogin(login: LoginRow): Promise<string> {
  const username = unseal(login.usernameCipher) ?? "";
  const password = unseal(login.secretCipher) ?? "";
  if (!login.loginUrl) throw new FetchRefused("Add the login page address.");
  const body = new URLSearchParams({ [login.userField || "username"]: username, [login.passField || "password"]: password }).toString();
  const page = await safeFetch(login.loginUrl, {}, { body, contentType: "application/x-www-form-urlencoded" });
  const cookies = cookieHeader(page.setCookies ?? []);
  if (!cookies) throw new FetchRefused("The site did not sign in (no session came back). It may need a browser; use the cookie method instead.");
  return cookies;
}

/** Headers that sign in to `login`'s site. Form logins reuse the cached session and log in again when asked. */
export async function loginHeaders(organizationId: string, login: LoginRow, fresh = false): Promise<Record<string, string>> {
  if (login.method === "cookie") return { cookie: unseal(login.secretCipher) ?? "" };
  if (login.method === "basic") {
    const pair = `${unseal(login.usernameCipher) ?? ""}:${unseal(login.secretCipher) ?? ""}`;
    return { authorization: `Basic ${Buffer.from(pair).toString("base64")}` };
  }
  let session = fresh ? null : unseal(login.sessionCipher);
  if (!session) {
    session = await formLogin(login);
    await tenantDb(organizationId).aggregatorLogin.updateMany({ where: { id: login.id }, data: { sessionCipher: seal(session), lastOkAt: new Date(), lastError: null } });
  }
  return { cookie: session };
}

/** The login a feed may use for `url`: the feed owner's own, else one an admin shared with the organization. */
export async function loginFor(organizationId: string, ownerId: string, url: string): Promise<LoginRow | null> {
  let host: string;
  try {
    host = new URL(url).hostname;
  } catch {
    return null;
  }
  const rows = await tenantDb(organizationId).aggregatorLogin.findMany({
    where: { OR: [{ ownerId }, { sharedWithOrg: true }] },
    select: { id: true, domain: true, method: true, loginUrl: true, userField: true, passField: true, usernameCipher: true, secretCipher: true, sessionCipher: true, ownerId: true },
  });
  const matching = rows.filter((row) => hostMatches(host, row.domain)).sort((a, b) => Number(b.ownerId === ownerId) - Number(a.ownerId === ownerId) || b.domain.length - a.domain.length);
  return matching[0] ?? null;
}

/** Try a login against `testUrl` (or the site's home page). Saves the result on the login. */
export async function testLogin(organizationId: string, loginId: string, testUrl?: string | null): Promise<{ ok: boolean; message: string }> {
  const db = tenantDb(organizationId);
  const login = await db.aggregatorLogin.findFirst({ where: { id: loginId } });
  if (!login) return { ok: false, message: "That login is gone." };
  try {
    // The test page must be on the login's own site: its password or cookie never goes anywhere else.
    const target = testUrl || `https://${login.domain}/`;
    let targetHost: string;
    try {
      targetHost = new URL(target).hostname;
    } catch {
      return { ok: false, message: "That test page is not a web address." };
    }
    if (!/^https:/i.test(target) || !hostMatches(targetHost, login.domain)) return { ok: false, message: `The test page must be an https page on ${login.domain}.` };
    const headers = await loginHeaders(organizationId, login, true);
    const page = await safeFetch(target, headers);
    const text = page.body.toString("utf8").slice(0, 200_000);
    const signedOut = /type=["']password["']/i.test(text) && /(sign in|log in|login)/i.test(text);
    const message = signedOut ? "The page still shows a sign-in form. Check the details, or use the cookie method." : "Signed in. The page opened.";
    await db.aggregatorLogin.updateMany({ where: { id: login.id }, data: signedOut ? { lastError: message } : { lastOkAt: new Date(), lastError: null } });
    return { ok: !signedOut, message };
  } catch (error) {
    const message = error instanceof FetchRefused ? error.message : "The site could not be reached.";
    await db.aggregatorLogin.updateMany({ where: { id: login.id }, data: { lastError: message.slice(0, 300) } });
    return { ok: false, message };
  }
}
