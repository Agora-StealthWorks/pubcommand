import { platformTx, Prisma, tenantDb } from "@pubcommand/db";
import type { ResendEvent } from "./webhook";

/**
 * The email log: every email sent through sendEmail() (lib/email.ts), and what Resend reports back.
 * Admin → Emails → Sent emails shows all of it; an organization's Settings → Email → Sent emails shows
 * only its own rows (the tenant client and row-level security). See docs/EMAILS.md.
 */

export type EmailLogKind = string;

const MAX_RECIPIENTS = 50;

/** How long a send waits for its log row before moving on (the row is still written when the database catches up). */
const RECORD_WAIT_MS = 1500;

/**
 * Records one send. Never throws, and never holds a send up for more than RECORD_WAIT_MS:
 * a log problem must never stop or slow an email or a sign-in.
 */
export async function recordEmail(input: Parameters<typeof writeEmailRecord>[0]): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([writeEmailRecord(input), new Promise<void>((resolve) => (timer = setTimeout(resolve, RECORD_WAIT_MS)))]);
  clearTimeout(timer);
}

async function writeEmailRecord(input: {
  organizationId?: string | null;
  kind: EmailLogKind;
  subject: string;
  fromHeader: string;
  recipients: string[];
  resendId?: string | null;
  viaOrgKey?: boolean;
  status: "sent" | "logged" | "failed";
  error?: string | null;
}): Promise<void> {
  try {
    await platformTx((tx) =>
      tx.emailMessage.create({
        data: {
          organizationId: input.organizationId ?? null,
          kind: input.kind.slice(0, 60),
          subject: input.subject.slice(0, 250),
          fromHeader: input.fromHeader.slice(0, 320),
          recipients: input.recipients.slice(0, MAX_RECIPIENTS).map((value) => value.trim().toLowerCase().slice(0, 320)),
          resendId: input.resendId ?? null,
          viaOrgKey: input.viaOrgKey ?? false,
          status: input.status,
          error: input.error ? input.error.slice(0, 300) : null,
        },
      }),
    );
  } catch (error) {
    console.error(`[email-log] could not record "${input.subject.slice(0, 80)}": ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** Days the log keeps an email (and its events). */
export const EMAIL_LOG_RETENTION_DAYS = 180;

/** Deletes log entries older than EMAIL_LOG_RETENTION_DAYS, in batches (events go with them). Returns how many. */
export async function purgeOldEmailLog(now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - EMAIL_LOG_RETENTION_DAYS * 24 * 60 * 60 * 1000);
  let deleted = 0;
  for (;;) {
    const batch = await platformTx((tx) => tx.emailMessage.findMany({ where: { createdAt: { lt: cutoff } }, select: { id: true }, take: 1000 }));
    if (!batch.length) return deleted;
    const { count } = await platformTx((tx) => tx.emailMessage.deleteMany({ where: { id: { in: batch.map((row) => row.id) } } }));
    deleted += count;
    if (batch.length < 1000) return deleted;
  }
}

/** Status after a delivery event: bounces and complaints win; delivered replaces sent / delayed. */
function nextStatus(current: string, type: ResendEvent["type"]): string {
  if (type === "email.bounced") return "bounced";
  if (type === "email.complained") return "complained";
  if (current === "bounced" || current === "complained") return current;
  if (type === "email.delivered" || type === "email.opened" || type === "email.clicked") return "delivered";
  if (type === "email.delivery_delayed" && current === "sent") return "delayed";
  return current;
}

/**
 * Applies one webhook event to its email. Returns "unknown" when PubCommand didn't log that email
 * (sent before the log existed, or by another app on the same Resend account) and "duplicate"
 * when this delivery was already applied (Resend retries).
 */
export async function applyResendEvent(eventId: string, event: ResendEvent): Promise<"applied" | "unknown" | "duplicate"> {
  // The log row is written just after Resend accepts the email, so a very fast event can arrive first.
  return platformTx(async (tx) => {
    // Lock the email's row so two events arriving together (a bounce and a delivery) can't overwrite each other's status.
    const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM email_messages WHERE resend_id = ${event.emailId} FOR UPDATE`;
    if (!locked.length) return "unknown";
    const message = await tx.emailMessage.findUnique({ where: { id: locked[0]!.id } });
    if (!message) return "unknown";
    try {
      await tx.emailMessageEvent.create({
        data: { messageId: message.id, organizationId: message.organizationId, eventId: eventId.slice(0, 200), type: event.type, url: event.url, occurredAt: event.occurredAt },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return "duplicate";
      throw error;
    }
    const at = event.occurredAt;
    const data: Prisma.EmailMessageUpdateInput = { status: nextStatus(message.status, event.type) };
    if (event.type === "email.delivered" && !message.deliveredAt) data.deliveredAt = at;
    if (event.type === "email.bounced") data.bouncedAt = at;
    if (event.type === "email.complained") data.complainedAt = at;
    if (event.type === "email.opened") {
      data.openCount = { increment: 1 };
      if (!message.firstOpenedAt || at < message.firstOpenedAt) data.firstOpenedAt = at;
      if (!message.lastOpenedAt || at > message.lastOpenedAt) data.lastOpenedAt = at;
    }
    if (event.type === "email.clicked") {
      data.clickCount = { increment: 1 };
      if (!message.lastClickedAt || at > message.lastClickedAt) {
        data.lastClickedAt = at;
        data.lastClickedUrl = event.url;
      }
    }
    await tx.emailMessage.update({ where: { id: message.id }, data });
    return "applied";
  });
}

export type EmailLogRow = {
  id: string;
  organizationId: string | null;
  kind: string;
  subject: string;
  fromHeader: string;
  recipients: string[];
  viaOrgKey: boolean;
  status: string;
  error: string | null;
  openCount: number;
  firstOpenedAt: Date | null;
  clickCount: number;
  lastClickedAt: Date | null;
  lastClickedUrl: string | null;
  createdAt: Date;
};

export const EMAIL_LOG_PAGE = 50;

const select = {
  id: true,
  organizationId: true,
  kind: true,
  subject: true,
  fromHeader: true,
  recipients: true,
  viaOrgKey: true,
  status: true,
  error: true,
  openCount: true,
  firstOpenedAt: true,
  clickCount: true,
  lastClickedAt: true,
  lastClickedUrl: true,
  createdAt: true,
} as const;

function searchWhere(search: string | undefined, before: Date | null): Prisma.EmailMessageWhereInput {
  const text = (search ?? "").trim().slice(0, 200);
  return {
    ...(before ? { createdAt: { lt: before } } : {}),
    ...(text ? { OR: [{ subject: { contains: text, mode: "insensitive" } }, { recipients: { has: text.toLowerCase() } }] } : {}),
  };
}

/** Console: every logged email, newest first. scope "platform" = PubCommand's own only. */
export async function listAllEmails(input: { scope: "all" | "platform"; search?: string; before?: Date | null }): Promise<EmailLogRow[]> {
  return platformTx((tx) =>
    tx.emailMessage.findMany({
      where: { ...searchWhere(input.search, input.before ?? null), ...(input.scope === "platform" ? { organizationId: null } : {}) },
      orderBy: { createdAt: "desc" },
      take: EMAIL_LOG_PAGE,
      select,
    }),
  );
}

/** One organization's emails, newest first (tenant client: never another organization's or PubCommand's own). */
export async function listOrgEmails(organizationId: string, input: { search?: string; before?: Date | null }): Promise<EmailLogRow[]> {
  return tenantDb(organizationId).emailMessage.findMany({
    where: { organizationId, ...searchWhere(input.search, input.before ?? null) },
    orderBy: { createdAt: "desc" },
    take: EMAIL_LOG_PAGE,
    select,
  });
}

/** Opens and clicks are only reported when the webhook is set up (RESEND_WEBHOOK_SECRET). */
export function emailTrackingConfigured(): boolean {
  return Boolean(process.env.RESEND_WEBHOOK_SECRET?.trim());
}
