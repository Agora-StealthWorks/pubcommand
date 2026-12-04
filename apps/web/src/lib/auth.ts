import {
  GATE_COOKIE,
  IMPERSONATION_COOKIE,
  SESSION_COOKIE,
  authCookieBase,
  consumeMagicLink,
  createLucia,
  hashMagicLinkToken,
  inspectMagicLink,
  issueMagicLink,
  normalizeEmail,
  openImpersonation,
  sealGate,
  sealImpersonation,
  verifyPassword,
  type MagicLinkStore,
} from "@pubcommand/auth";
import { buildSiteUrl, isAgentEmail, platformCan, PLATFORM_PERMISSIONS, safeNextUrl, sessionIdleExpired, sessionNeedsTouch, staffTwoFactorRequiredBy, type PlatformRole, type ToolEffect } from "@pubcommand/core";
import { activateInvitedMemberships, rawPrisma, tenantDb } from "@pubcommand/db";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { AGENT_HEADER, readAgentPass, type AgentPass } from "@/features/agents/assertion";
import { AgentRefusedError, agentRefusal, refusalLocation } from "@/features/agents/agent-guard";
import { mcpSwitchedOff } from "@/features/agents/kill-switch";
import { recordLogin, type LoginMethod } from "@/features/usage/record";

const lucia = createLucia(rawPrisma());

function secret(): string {
  const value = process.env.AUTH_SECRET ?? "";
  if (value.length < 16) throw new Error("AUTH_SECRET must be at least 16 characters.");
  return value;
}

function rootDomain(): string {
  return process.env.ROOT_DOMAIN ?? "localhost";
}

const magicLinks: MagicLinkStore = {
  async save(record) {
    await rawPrisma().magicLink.create({ data: record });
  },
  async find(tokenHash) {
    return rawPrisma().magicLink.findUnique({
      where: { tokenHash },
      select: { id: true, userId: true, purpose: true, expiresAt: true, consumedAt: true },
    });
  },
  async markConsumed(id, now) {
    // Conditional update: only one request can use a token, even when two arrive together.
    return rawPrisma().$transaction(async (tx) => {
      const result = await tx.magicLink.updateMany({ where: { id, consumedAt: null }, data: { consumedAt: now } });
      if (result.count !== 1) return false;
      // Using one link retires that person's other unused links of the same kind. Earlier emails stay good
      // until then: people ask twice and click whichever email arrives first (scanned mail arrives late).
      const used = await tx.magicLink.findUniqueOrThrow({ where: { id }, select: { userId: true, purpose: true } });
      await tx.magicLink.updateMany({ where: { userId: used.userId, purpose: used.purpose, consumedAt: null }, data: { consumedAt: now } });
      return true;
    });
  },
};

/**
 * The signed-in user and session, or nulls. A session that has been idle longer than the
 * person's timeout (default 12 hours, set per user in the console) is ended here. Every
 * request counts as activity (written at most once a minute) unless `touch` is false, which
 * the usage heartbeat uses when the person has not touched the page.
 */
/**
 * The AI agent a page request acts for, from the page bridge's signed pass (x-pc-agent), after
 * re-checking that the agent and its token are still live. Null for every other request.
 */
export const readAgentPassFromRequest = cache(async (): Promise<AgentPass | null> => (await readAgentFromRequest())?.pass ?? null);

/**
 * True when the request carries an agent pass header at all, valid or not (even while the MCP is switched off,
 * when readAgentFromRequest returns null). Used where an agent must never act, such as the emergency off switch.
 */
export async function requestCarriesAgentPass(): Promise<boolean> {
  return (await headers()).has(AGENT_HEADER);
}

/** The agent behind a page request's pass, with its live level (re-read from its row), or null. */
export type RequestAgent = {
  pass: AgentPass;
  agent: { scope: "organization" | "platform"; level: string; customAccess: unknown; accessFromRole: boolean };
};

export const readAgentFromRequest = cache(async (): Promise<RequestAgent | null> => {
  const requestHeaders = await headers();
  const pass = readAgentPass(requestHeaders.get(AGENT_HEADER));
  if (!pass) return null;
  // A read-only pass (browsing, screenshots) never runs a server action or sends anything: only
  // GET and HEAD (middleware sets x-pc-method), and never a body (a no-JS form post, an
  // /agent-api write has a content type).
  if (pass.v) {
    const method = requestHeaders.get("x-pc-method");
    if (method && method !== "GET" && method !== "HEAD") return null;
    if (requestHeaders.get("next-action") || requestHeaders.get("content-type") || Number(requestHeaders.get("content-length") ?? 0) > 0) return null;
  }
  const db = tenantDb(pass.h);
  const [agent, token] = await Promise.all([
    db.aiAgent.findFirst({ where: { id: pass.a, userId: pass.u }, select: { pausedAt: true, removedAt: true, scope: true, level: true, customAccess: true, accessFromRole: true } }),
    db.aiAgentToken.findFirst({ where: { id: pass.t, agentId: pass.a }, select: { revokedAt: true, expiresAt: true } }),
  ]);
  if (!agent || agent.pausedAt || agent.removedAt || !token || token.revokedAt || (token.expiresAt && token.expiresAt <= new Date())) return null;
  // An organization agent works only in its own organization.
  // Viewing as a role, read-only browsing and other hosts are for platform agents only.
  if (agent.scope !== "platform" && (pass.o !== pass.h || pass.r || pass.v)) return null;
  // The emergency off switch (features/agents/kill-switch.ts): no pass works while it is off for the agent's
  // organization (the console workspace for platform agents: the platform switch only).
  if ((await mcpSwitchedOff(pass.h)).off) return null;
  return {
    pass,
    agent: { scope: agent.scope === "platform" ? "platform" : "organization", level: agent.level, customAccess: agent.customAccess, accessFromRole: agent.accessFromRole },
  };
});

/**
 * Guard for destructive server actions (deletes, trash, archive, merge): an AI agent using the
 * app through the page bridge may run one only when its level allows the effect (Admin levels for
 * "delete" and "admin"; a Custom agent needs MANAGE on `moduleId`, the action's app). A no-op
 * for people. Call it at the top of every delete, discard, remove, merge or archive action.
 * A refusal sends the request back to its page with ?error= (the bridge reports it to the agent).
 */
export async function assertAgentMay(effect: ToolEffect, moduleId: string): Promise<void> {
  const request = await readAgentFromRequest();
  if (!request) return;
  const message = agentRefusal(request.agent, effect, moduleId);
  if (!message) return;
  // Back to the page with ?error=, so the page bridge reports the refusal like any form error
  // (a thrown error would reach the agent as a bare 500).
  const requestHeaders = await headers();
  const location = refusalLocation(requestHeaders.get("x-pc-pathname"), requestHeaders.get("x-pc-search"), message);
  if (location) redirect(location);
  throw new AgentRefusedError(message);
}

export async function readSession(options: { touch?: boolean } = {}) {
  // An AI agent using the app through the MCP page bridge: it is its own user, with no session row.
  const pass = await readAgentPassFromRequest();
  if (pass) {
    const user = await rawPrisma().user.findUnique({ where: { id: pass.u }, select: { id: true, email: true, name: true, disabledAt: true } });
    if (!user || user.disabledAt) return { user: null, session: null };
    const now = new Date();
    return {
      user: { id: user.id, email: user.email, name: user.name, idleTimeoutMinutes: null },
      session: { id: `agent:${pass.t}`, userId: user.id, expiresAt: new Date(pass.e), fresh: false, mfaVerified: false, lastActiveAt: now },
    } as Awaited<ReturnType<typeof lucia.validateSession>>;
  }
  const jar = await cookies();
  const sessionId = jar.get(SESSION_COOKIE)?.value ?? null;
  if (!sessionId) return { user: null, session: null };
  const auth = await lucia.validateSession(sessionId);
  if (!auth.user || !auth.session) return auth;
  const account = await rawPrisma().user.findUnique({ where: { id: auth.user.id }, select: { disabledAt: true, email: true } });
  // AI agents work only through the MCP server with their tokens, never with a browser session.
  if (account?.disabledAt || isAgentEmail(account?.email)) return { user: null, session: null };
  const now = new Date();
  const lastActiveAt = auth.session.lastActiveAt ?? now;
  if (sessionIdleExpired(lastActiveAt, auth.user.idleTimeoutMinutes, now)) {
    await lucia.invalidateSession(auth.session.id).catch(() => undefined);
    return { user: null, session: null };
  }
  if (options.touch !== false && sessionNeedsTouch(lastActiveAt, now)) {
    await rawPrisma()
      .session.updateMany({ where: { id: auth.session.id, lastActiveAt: { lt: new Date(now.getTime() - 30_000) } }, data: { lastActiveAt: now } })
      .catch(() => undefined);
  }
  return auth;
}

export async function readStaff(userId: string) {
  const staff = await rawPrisma().platformStaff.findUnique({ where: { userId } });
  if (!staff || staff.disabledAt) return null;
  return staff;
}

export async function readImpersonation(staffUserId: string) {
  const token = (await cookies()).get(IMPERSONATION_COOKIE)?.value;
  if (!token) return null;
  const payload = await openImpersonation(token, secret());
  if (!payload || payload.staffUserId !== staffUserId) return null;
  const staff = await readStaff(staffUserId);
  if (!staff || !platformCan(staff.role, PLATFORM_PERMISSIONS.impersonate)) return null;
  return payload;
}

async function writeGate(input: { sid: string; uid: string; role: PlatformRole; mfa: boolean } | null) {
  const jar = await cookies();
  if (!input) {
    jar.set(GATE_COOKIE, "", { ...authCookieBase(), maxAge: 0 });
    return;
  }
  const token = await sealGate(input, secret());
  jar.set(GATE_COOKIE, token, { ...authCookieBase(), maxAge: 60 * 60 * 12 });
}

/**
 * Staff two-factor is off unless REQUIRE_STAFF_2FA=true, and is paused outright while
 * STAFF_TWO_FACTOR_PAUSED is true (core/platform.ts). When off, a password or magic-link
 * sign-in is enough to open the admin console.
 */
export function staffTwoFactorRequired(): boolean {
  return staffTwoFactorRequiredBy(process.env);
}

/** True when this staff member may use the console with this session. */
export function staffReady(
  staff: { totpConfirmedAt: Date | null } | null,
  session: { mfaVerified: boolean } | null,
): boolean {
  if (!staff || !session) return false;
  if (!staffTwoFactorRequired()) return true;
  return Boolean(staff.totpConfirmedAt) && session.mfaVerified;
}

export async function establishSession(userId: string, method: LoginMethod = "magic_link") {
  // AI agents never get a browser session (every sign-in route funnels through here).
  const account = await rawPrisma().user.findUnique({ where: { id: userId }, select: { email: true } });
  if (!account || isAgentEmail(account.email)) throw new Error("This account cannot sign in.");
  // Signing in by any method (password or magic link) accepts pending invites.
  await activateInvitedMemberships(userId);
  const mfaVerified = !staffTwoFactorRequired();
  const session = await lucia.createSession(userId, { mfaVerified });
  await recordLogin(userId, method);
  const cookie = lucia.createSessionCookie(session.id);
  const jar = await cookies();
  jar.set(cookie.name, cookie.value, cookie.attributes);
  const staff = await readStaff(userId);
  if (staff) {
    await writeGate({ sid: session.id, uid: userId, role: staff.role, mfa: mfaVerified });
  } else {
    await writeGate(null);
  }
  return { session, staff };
}

export async function markSessionMfa(sessionId: string, userId: string) {
  await rawPrisma().session.update({ where: { id: sessionId }, data: { mfaVerified: true } });
  const staff = await readStaff(userId);
  if (!staff) return;
  await writeGate({ sid: sessionId, uid: userId, role: staff.role, mfa: true });
}

/**
 * Reissues the staff pass for the current session after checking the database.
 * Returns "staff" when a pass was written, "anonymous" with no session, "not_staff" otherwise.
 */
export async function refreshGate(): Promise<"staff" | "anonymous" | "not_staff"> {
  const { user, session } = await readSession();
  if (!user || !session) return "anonymous";
  const staff = await readStaff(user.id);
  if (!staff) {
    await writeGate(null);
    return "not_staff";
  }
  await writeGate({ sid: session.id, uid: user.id, role: staff.role, mfa: session.mfaVerified || !staffTwoFactorRequired() });
  return "staff";
}

export function loginDestination(input: { staff: boolean; next: string | null; requestHost: string }) {
  const root = rootDomain();
  if (input.staff && staffTwoFactorRequired()) {
    return buildSiteUrl({ rootDomain: root, requestHost: input.requestHost, site: { kind: "admin" }, pathname: "/2fa" });
  }
  return (
    safeNextUrl(input.next, root) ??
    buildSiteUrl({ rootDomain: root, requestHost: input.requestHost, site: { kind: "app" }, pathname: "/" })
  );
}

export async function logoutCurrent() {
  const { session } = await readSession();
  if (session) await lucia.invalidateSession(session.id);
  const jar = await cookies();
  const blank = lucia.createBlankSessionCookie();
  jar.set(blank.name, blank.value, blank.attributes);
  jar.set(GATE_COOKIE, "", { ...authCookieBase(), maxAge: 0 });
  jar.set(IMPERSONATION_COOKIE, "", { ...authCookieBase(), maxAge: 0 });
}

/** An invite link: 7 days, single use. Earlier invite emails keep working until one of them is used. */
export async function createInviteLink(userId: string) {
  return issueMagicLink(magicLinks, userId, new Date(), "invite");
}

export async function sendMagicLink(email: string) {
  if (isAgentEmail(email)) return null;
  const user = await rawPrisma().user.findFirst({
    where: { email: { equals: normalizeEmail(email), mode: "insensitive" } },
  });
  if (!user) return null;
  return issueMagicLink(magicLinks, user.id);
}

const SIGN_IN_PURPOSES = ["login", "invite"] as const;

/** Whether a sign-in or invite link is still good, without using it up (link scanners only open it). */
export async function checkMagicLink(token: string) {
  return inspectMagicLink(magicLinks, token, new Date(), SIGN_IN_PURPOSES);
}

/** Uses up a sign-in or invite link. A password reset token is refused here. */
export async function verifyMagicLink(token: string) {
  return consumeMagicLink(magicLinks, token, new Date(), SIGN_IN_PURPOSES);
}

/**
 * Why a sign-in or invite link was refused: "used" (it, or another of that person's links, was used)
 * or "invalid" (unknown, expired, or not a sign-in link), plus whose link it is. Only for choosing
 * the message and for spotting the owner clicking it again while already signed in: it never
 * signs anyone in.
 */
export async function refusedMagicLink(token: string): Promise<{ reason: "used" | "invalid"; userId: string | null }> {
  if (!token) return { reason: "invalid", userId: null };
  const record = await magicLinks.find(hashMagicLinkToken(token));
  if (!record || !(SIGN_IN_PURPOSES as readonly string[]).includes(record.purpose)) return { reason: "invalid", userId: null };
  return { reason: record.consumedAt ? "used" : "invalid", userId: record.userId };
}

/** The signed-in user's id, or null (also outside a request, where there are no cookies). */
export async function signedInUserId(): Promise<string | null> {
  try {
    return (await readSession({ touch: false })).user?.id ?? null;
  } catch {
    return null;
  }
}

// Password reset ---------------------------------------------------------------

/**
 * Issues a 30-minute, single-use reset token for an active account, or null when there is
 * no such account (callers show the same message either way). Earlier reset emails keep
 * working until one of them is used: people ask twice and click whichever email arrives first.
 */
export async function issuePasswordReset(email: string): Promise<{ token: string; expiresAt: Date; userId: string; email: string } | null> {
  if (isAgentEmail(email)) return null;
  const user = await rawPrisma().user.findFirst({
    where: { email: { equals: normalizeEmail(email), mode: "insensitive" }, disabledAt: null, deletedAt: null },
    select: { id: true, email: true },
  });
  if (!user) return null;
  const issued = await issueMagicLink(magicLinks, user.id, new Date(), "password_reset");
  return { ...issued, userId: user.id, email: user.email };
}

/** The account a reset token belongs to, without using the token up. Null when invalid, expired, used or disabled. */
export async function checkPasswordReset(token: string): Promise<{ userId: string; email: string } | null> {
  const found = await inspectMagicLink(magicLinks, token, new Date(), "password_reset");
  if (!found) return null;
  const user = await rawPrisma().user.findUnique({ where: { id: found.userId }, select: { email: true, disabledAt: true, deletedAt: true } });
  if (!user || user.disabledAt || user.deletedAt) return null;
  return { userId: found.userId, email: user.email };
}

/** Uses up a reset token. Null when invalid, expired, already used, or not a reset token. */
export async function consumePasswordReset(token: string): Promise<{ userId: string } | null> {
  return consumeMagicLink(magicLinks, token, new Date(), "password_reset");
}

export { hashMagicLinkToken, lucia, normalizeEmail, verifyPassword, sealImpersonation, secret, rootDomain };
