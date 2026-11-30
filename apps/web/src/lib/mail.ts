import { recordEmail } from "@/features/email-log/store";
import { addressOf, buildSiteUrl, formatFrom, inviteEmail, signInLinkEmail, resolveSite, systemEmailFromName, type SystemEmailOverrides } from "@pubcommand/core";
export const DEFAULT_EMAIL_FROM = "login@pubcommand.com";

export type MagicLinkDelivery = "sent" | "logged" | "failed";

type MailEnv = {
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
  NODE_ENV?: string;
  AUTH_DEV_EXPOSE_LINKS?: string;
};

type MailResponse = {
  ok: boolean;
  status: number;
  text: () => Promise<string>;
};

/** Resend's id for a sent email ({"id": "…"}), for matching opens and clicks. Null when it can't be read. */
async function readResendId(response: MailResponse): Promise<string | null> {
  try {
    const data = JSON.parse(await response.text()) as { id?: unknown };
    return typeof data.id === "string" ? data.id : null;
  } catch {
    return null;
  }
}

export function emailFrom(env: MailEnv = process.env): string {
  const value = env.EMAIL_FROM?.trim() ?? "";
  return value.length > 0 ? value : DEFAULT_EMAIL_FROM;
}

/**
 * The From header of PubCommand's system emails: the From name set in Admin → Emails → Layout
 * ("PubCommand" by default) with PubCommand's verified address (EMAIL_FROM).
 */
export function systemEmailFrom(overrides?: SystemEmailOverrides | null, env: MailEnv = process.env): string {
  return formatFrom(systemEmailFromName(overrides), addressOf(emailFrom(env)));
}

/** "Email me a link" sign-in. Off unless EMAIL_LOGIN_ENABLED=true (invite links still work). */
export function emailLoginEnabled(env: MailEnv = process.env): boolean {
  return (env as Record<string, string | undefined>).EMAIL_LOGIN_ENABLED === "true";
}

export function exposeMagicLinkOnPage(env: MailEnv = process.env): boolean {
  return env.NODE_ENV !== "production" && env.AUTH_DEV_EXPOSE_LINKS === "true";
}

/**
 * Where the reset link in the email points. Asked for on the console (admin.) or anywhere that
 * isn't the app or an organization's address, it goes to the app host, so the email never sends
 * people to the admin address. The session cookie
 * covers every host, so staff still reach the console after choosing a password.
 * Organization and app hosts keep their own address.
 */
export function passwordResetLinkOrigin(origin: string, root: string): string {
  const url = new URL(origin);
  const site = resolveSite(url.host, root, url.searchParams);
  // Only PubCommand's own app and organization addresses are kept. Anything else (the console, the
  // marketing site, an unknown host from a forged X-Forwarded-Host) gets the app address, so a reset
  // link can never point at a host PubCommand does not control.
  if (site.kind === "app" || site.kind === "org") return origin;
  return new URL(buildSiteUrl({ rootDomain: root, requestHost: url.host, site: { kind: "app" }, pathname: "/" })).origin;
}

export function magicLinkUrl(origin: string, token: string): string {
  return `${origin}/api/auth/magic-link/verify?token=${token}`;
}

export async function deliverMagicLink(input: {
  to: string;
  url: string;
  kind: "login" | "invite";
  /** Invites: the organization they are joining, named in the subject and heading. */
  organizationName?: string | null;
  /** Staff edits to the copy (Admin → Emails); callers load them with loadSystemEmailOverrides(). */
  overrides?: SystemEmailOverrides | null;
  /** Invites: the organization they are joining, so its admins see the invite in their email log. */
  organizationId?: string | null;
  env?: MailEnv;
  fetchImpl?: (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<MailResponse>;
  log?: (line: string) => void;
  errorLog?: (line: string) => void;
}): Promise<MagicLinkDelivery> {
  const env = input.env ?? process.env;
  const log = input.log ?? ((line: string) => console.info(line));
  const errorLog = input.errorLog ?? ((line: string) => console.error(line));
  const apiKey = env.RESEND_API_KEY?.trim() ?? "";
  const logKind = input.kind === "login" ? "sign_in" : input.organizationName?.trim() ? "invite_organization" : "invite_staff";
  const from = systemEmailFrom(input.overrides, env);
  if (!apiKey) {
    log(`[magic-link] ${input.url}`);
    await recordEmail({ organizationId: input.organizationId ?? null, kind: logKind, subject: "(not sent: email is not set up)", fromHeader: from, recipients: [input.to], status: "logged" });
    return "logged";
  }

  let origin: string | null = null;
  try {
    origin = new URL(input.url).origin;
  } catch {
    origin = null;
  }
  const { subject, ...body } =
    input.kind === "invite" ? inviteEmail({ link: input.url, origin, organizationName: input.organizationName, overrides: input.overrides })
      : signInLinkEmail({ link: input.url, origin, overrides: input.overrides });
  const response = await (input.fetchImpl ?? fetch)("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: [input.to],
      subject,
      html: body.html,
      text: body.text,
    }),
  });
  if (!response.ok) {
    const detail = await response.text();
    errorLog(`[magic-link] Resend failed (${response.status}) ${detail}`);
    await recordEmail({ organizationId: input.organizationId ?? null, kind: logKind, subject, fromHeader: from, recipients: [input.to], status: "failed", error: `The email service returned ${response.status}.` });
    return "failed";
  }
  const resendId = await readResendId(response);
  await recordEmail({ organizationId: input.organizationId ?? null, kind: logKind, subject, fromHeader: from, recipients: [input.to], resendId, status: "sent" });
  return "sent";
}
