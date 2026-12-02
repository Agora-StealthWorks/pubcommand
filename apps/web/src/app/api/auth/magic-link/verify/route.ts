import { buildSiteUrl, resolveSite } from "@pubcommand/core";
import { rawPrisma } from "@pubcommand/db";
import { NextResponse } from "next/server";
import { checkMagicLink, establishSession, loginDestination, readStaff, refusedMagicLink, rootDomain, signedInUserId, staffTwoFactorRequired, verifyMagicLink } from "@/lib/auth";
import { withBufferedBody } from "@/lib/buffered-body";

/**
 * Someone who arrived by a link (an invite) and has no password yet goes to Your account to set one,
 * because email sign-in is usually off and they would otherwise be locked out next time.
 * Prefers the organization whose address the link was opened on.
 */
async function setPasswordDestination(userId: string, requestHost: string, origin: string, search: URLSearchParams): Promise<string | null> {
  const memberships = await rawPrisma().membership.findMany({
    where: { userId, status: "ACTIVE", organization: { deletedAt: null, suspendedAt: null } },
    select: { organization: { select: { slug: true } } },
    orderBy: { createdAt: "asc" },
  });
  if (memberships.length === 0) return null;
  const site = resolveSite(requestHost, rootDomain(), search);
  const here = site.kind === "org" ? memberships.find((row) => row.organization.slug === site.slug) : undefined;
  // Same host as the link: stay on it (the session cookie was just set here).
  if (here) return new URL(`/account?welcome=1${search.get("org") ? `&org=${encodeURIComponent(here.organization.slug)}` : ""}`, origin).toString();
  const slug = memberships[0]!.organization.slug;
  return buildSiteUrl({ rootDomain: rootDomain(), requestHost, site: { kind: "org", slug }, pathname: "/account", search: "?welcome=1" });
}

function requestOrigin(request: Request) {
  const host = (request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "localhost:3000").split(",")[0]!.trim();
  const proto = request.headers.get("x-forwarded-proto") ?? "http";
  return { host, origin: `${proto}://${host}` };
}

const INVALID = "/login?error=That sign-in link is invalid or expired.";
const USED = `/login?error=${encodeURIComponent('That link was already used or replaced by a newer invite. If you are not signed in, click "Forgot your password?" below to set a password.')}`;

/**
 * Where a refused link goes. People double-click Continue (or click again while the first click is
 * still signing them in), and the browser then shows the second click's refusal even though the
 * first one worked; people also open the email again later. So when the link's owner is already
 * signed in on this browser, it is not an error: send them on as if the link had just worked.
 * The link itself stays single-use.
 */
async function refused(request: Request, token: string, next: string | null, status?: 303): Promise<NextResponse> {
  const url = new URL(request.url);
  const { host, origin } = requestOrigin(request);
  const { reason, userId } = await refusedMagicLink(token);
  if (userId && (await signedInUserId()) === userId) {
    // Same landing as a successful click: staff finish two-factor first, others without a password set one.
    const staff = Boolean(await readStaff(userId));
    const needsTwoFactor = staff && staffTwoFactorRequired();
    const account = await rawPrisma().user.findUnique({ where: { id: userId }, select: { passwordHash: true } });
    const setPassword = account && !account.passwordHash && !needsTwoFactor ? await setPasswordDestination(userId, host, origin, url.searchParams) : null;
    return NextResponse.redirect(new URL(setPassword ?? loginDestination({ staff, next, requestHost: host }), origin), status);
  }
  return NextResponse.redirect(new URL(reason === "used" ? USED : INVALID, origin), status);
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/**
 * Only the Continue form on this same address may use a link, so another site cannot sign someone
 * in to a stranger's account. Browsers always send Origin on a form POST; a missing, "null" or
 * unparseable Origin is refused.
 */
function sameOriginPost(request: Request, host: string): boolean {
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite && fetchSite !== "same-origin") return false;
  const sentFrom = request.headers.get("origin");
  if (!sentFrom || sentFrom === "null") return false;
  try {
    return new URL(sentFrom).host === host;
  } catch {
    return false;
  }
}

/**
 * The "Continue" page. Opening the link only shows this; the click (a POST) signs the person in.
 * The button turns off after the first click so a double click cannot send a second POST.
 */
function continuePage(token: string, next: string | null): string {
  const nextField = next ? `<input type="hidden" name="next" value="${escapeHtml(next)}">` : "";
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow"><title>Sign in to PubCommand</title>
<style>
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f4f5f7;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;color:#111827}
main{background:#fff;border:1px solid #e5e7eb;border-radius:12px;padding:32px;max-width:380px;width:calc(100% - 48px);text-align:center}
h1{font-size:22px;margin:0 0 8px}p{color:#4b5563;margin:0 0 24px;line-height:1.5}
button{width:100%;padding:12px;border:0;border-radius:8px;background:#2b4ccf;color:#fff;font-size:16px;font-weight:600;cursor:pointer}button:disabled{opacity:.7;cursor:wait}
</style></head>
<body onpageshow="var b=document.querySelector('button');b.disabled=false;b.textContent='Continue';"><main><h1>Welcome to PubCommand</h1><p>Click below to finish signing in.</p>
<form method="post" onsubmit="var b=this.querySelector('button');if(b.disabled)return false;b.disabled=true;b.textContent='Signing you in…';"><input type="hidden" name="token" value="${escapeHtml(token)}">${nextField}<button type="submit">Continue</button></form>
</main></body></html>`;
}

/**
 * Opening the emailed link does not use it up: company email scanners open every link before
 * the person sees the email, and used to burn invites. A good link shows a Continue button.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const token = url.searchParams.get("token") ?? "";
  if (!(await checkMagicLink(token))) return refused(request, token, url.searchParams.get("next"));
  return new NextResponse(continuePage(token, url.searchParams.get("next")), {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-robots-tag": "noindex",
      // Same-origin keeps the token off other sites while still sending a real Origin on the POST.
      "referrer-policy": "same-origin",
      // No other site may frame this page and trick a click on Continue.
      "content-security-policy": "frame-ancestors 'none'; form-action 'self'",
      "x-frame-options": "DENY",
    },
  });
}

/** The Continue click: uses the link up and signs the person in. */
async function handlePost(request: Request) {
  const url = new URL(request.url);
  const { host, origin } = requestOrigin(request);
  if (!sameOriginPost(request, host)) return NextResponse.redirect(new URL(INVALID, origin), 303);
  const form = await request.formData().catch(() => null);
  const token = String(form?.get("token") ?? "");
  const nextValue = form?.get("next");
  const next = typeof nextValue === "string" && nextValue ? nextValue : null;
  const consumed = await verifyMagicLink(token);
  if (!consumed) return refused(request, token, next, 303);
  const account = await rawPrisma().user.findUnique({ where: { id: consumed.userId }, select: { disabledAt: true, passwordHash: true } });
  if (!account || account.disabledAt) {
    return NextResponse.redirect(new URL("/login?error=This account is disabled.", origin), 303);
  }
  const { staff } = await establishSession(consumed.userId);
  // Staff who still need two-factor finish that first; everyone else without a password sets one.
  const needsTwoFactor = Boolean(staff) && staffTwoFactorRequired();
  const setPassword = !account.passwordHash && !needsTwoFactor ? await setPasswordDestination(consumed.userId, host, origin, url.searchParams) : null;
  return NextResponse.redirect(new URL(setPassword ?? loginDestination({ staff: Boolean(staff), next, requestHost: host }), origin), 303);
}

export const POST = withBufferedBody(handlePost, { maxBytes: 64 * 1024 });
