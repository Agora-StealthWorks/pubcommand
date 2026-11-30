import { recordEmail } from "@/features/email-log/store";
import { emailFrom } from "./mail";

export type EmailResult = { status: "sent"; id: string | null } | { status: "logged" } | { status: "failed"; reason: string };

/**
 * Sends one email through Resend (RESEND_API_KEY). Without a key nothing is sent
 * and the result is "logged" (subject and recipient only, never the body), so
 * callers can show "email is not set up". Never throws.
 *
 * Callers must only email addresses the user expects (reviewers they named,
 * their own team, subscribers who opted in). Never send on someone's behalf
 * to an address they did not choose.
 */
export async function sendEmail(input: {
  to: string | string[];
  subject: string;
  html: string;
  text?: string;
  replyTo?: string;
  from?: string;
  attachments?: { filename: string; content: Buffer | Uint8Array }[];
  /** Another Resend key (an organization's own). Defaults to PubCommand's RESEND_API_KEY. */
  apiKey?: string | null;
  fetchImpl?: typeof fetch;
  /**
   * The email log (Admin → Emails → Sent emails; the organization's Settings → Email → Sent emails):
   * what sent it and for which organization (none = PubCommand's own). Every send is logged;
   * without this it is logged as kind "other" with no organization.
   */
  log?: { kind: string; organizationId?: string | null; viaOrgKey?: boolean };
}): Promise<EmailResult> {
  const result = await deliver(input);
  if (result.status === "failed" && result.reason === "No recipient.") return result;
  const from = input.from ?? emailFrom();
  await recordEmail({
    organizationId: input.log?.organizationId ?? null,
    kind: input.log?.kind ?? "other",
    subject: input.subject,
    fromHeader: from,
    recipients: (Array.isArray(input.to) ? input.to : [input.to]).map((value) => value.trim()).filter(Boolean),
    resendId: result.status === "sent" ? result.id : null,
    viaOrgKey: input.log?.viaOrgKey ?? false,
    status: result.status,
    error: result.status === "failed" ? result.reason : null,
  });
  return result;
}

async function deliver(input: Parameters<typeof sendEmail>[0]): Promise<EmailResult> {
  const recipients = (Array.isArray(input.to) ? input.to : [input.to]).map((value) => value.trim()).filter(Boolean);
  if (recipients.length === 0) return { status: "failed", reason: "No recipient." };
  const apiKey = (input.apiKey ?? process.env.RESEND_API_KEY)?.trim() ?? "";
  if (!apiKey) {
    console.info(`[email] not sent (RESEND_API_KEY unset): "${input.subject}" to ${recipients.length} recipient(s)`);
    return { status: "logged" };
  }
  try {
    const response = await (input.fetchImpl ?? fetch)(`${resendApiBase()}/emails`, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: input.from ?? emailFrom(),
        to: recipients,
        subject: input.subject.slice(0, 250),
        html: input.html,
        ...(input.text ? { text: input.text } : {}),
        ...(input.replyTo ? { reply_to: input.replyTo } : {}),
        ...(input.attachments?.length
          ? { attachments: input.attachments.map((file) => ({ filename: file.filename, content: Buffer.from(file.content).toString("base64") })) }
          : {}),
      }),
    });
    if (!response.ok) {
      const body = (await response.text()).slice(0, 300);
      console.error(`[email] Resend failed (${response.status}) ${body}`);
      return { status: "failed", reason: `The email service returned ${response.status}.` };
    }
    const data = (await response.json().catch(() => ({}))) as { id?: string };
    return { status: "sent", id: data.id ?? null };
  } catch (error) {
    return { status: "failed", reason: error instanceof Error ? error.message : "Email failed." };
  }
}

/** Resend's API. RESEND_API_URL points tests at a local mock server; it is never needed in production. */
export function resendApiBase(): string {
  return (process.env.RESEND_API_URL?.trim() || "https://api.resend.com").replace(/\/+$/, "");
}

export function emailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY?.trim());
}

/** Escapes text for use inside an email's HTML. */
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);
}
