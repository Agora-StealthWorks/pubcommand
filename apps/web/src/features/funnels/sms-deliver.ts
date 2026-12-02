import https from "node:https";
import { tenantDb } from "@pubcommand/db";
import { effectiveSmsTarget, isSmsApiUrl, pageOverrides, publicationSmsReady, readSmsSignupAnswer, smsSignupPayload, type PublicationSms } from "../../../../../modules/funnels/sms";
import { guardedLookup } from "../research/fetch";

/**
 * Sends funnel SMS sign-ups to the SMS signup API of the publication the form
 * picked (Publication Setup → Integrations). Every publication has its own
 * settings; there is no platform-wide account. The sign-up is always kept in
 * PubCommand too, with whether it was delivered.
 */

const TIMEOUT_MS = 15_000;
const MAX_BYTES = 64 * 1024;

export const PUBLICATION_SMS_SELECT = { smsEnabled: true, smsApiUrl: true, smsSystem: true, smsListCodes: true, smsSourceCode: true, smsCampaignName: true } as const;

type Answer = { ok: true } | { ok: false; message: string };

/** POST JSON over https: no redirects, private addresses refused at connect time. */
function postJson(url: string, body: unknown): Promise<Answer> {
  if (!isSmsApiUrl(url)) return Promise.resolve({ ok: false, message: "The publication's SMS API address is not a public https address." });
  const payload = Buffer.from(JSON.stringify(body));
  return new Promise((resolve) => {
    const request = https.request(
      url,
      { method: "POST", headers: { "content-type": "application/json", "content-length": payload.length, accept: "application/json" }, lookup: guardedLookup, timeout: TIMEOUT_MS, agent: false },
      (response) => {
        const chunks: Buffer[] = [];
        let size = 0;
        response.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_BYTES) request.destroy(new Error("answer too large"));
          else chunks.push(chunk);
        });
        response.on("end", () => {
          let parsed: unknown = null;
          try {
            parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
          } catch {
            parsed = null;
          }
          const status = response.statusCode ?? 0;
          resolve(readSmsSignupAnswer(status >= 200 && status < 300, parsed));
        });
        response.on("error", (error) => resolve({ ok: false, message: `Network error: ${error.message}`.slice(0, 300) }));
      },
    );
    request.on("timeout", () => request.destroy(new Error("the SMS system took too long to answer")));
    request.on("error", (error: Error & { code?: string }) => resolve({ ok: false, message: (error.code === "EPRIVATE" ? "The SMS API address points inside a private network." : `Network error: ${error.message}`).slice(0, 300) }));
    request.end(payload);
  });
}

export type SmsDeliveryInput = {
  form: { listCodes: string; sourceCode: string; campaignName: string };
  publication: PublicationSms | null;
  phone: string;
  email: string | null;
  consentText: string;
  pageUrl: string | null;
  ip: string;
  userAgent: string;
};

/** null = nothing to send to (no publication, or its SMS integration is off or incomplete). */
export async function deliverSmsSignup(input: SmsDeliveryInput): Promise<Answer | null> {
  if (!publicationSmsReady(input.publication)) return null;
  const target = effectiveSmsTarget(input.publication, input.form);
  const body = smsSignupPayload(target, {
    phone: input.phone,
    email: input.email,
    consentText: input.consentText,
    sourceUrl: (input.pageUrl ?? "").slice(0, 2000),
    ip: input.ip,
    userAgent: input.userAgent.slice(0, 500),
    ...pageOverrides(input.pageUrl),
  });
  const answer = await postJson(target.apiUrl, body);
  if (!answer.ok) console.warn("[funnels/sms] signup not delivered", { message: answer.message });
  return answer;
}

/** The delivery columns to store on the opt-in row. */
export function deliveryColumns(answer: Answer | null): { deliveryStatus: string | null; deliveryMessage: string | null; deliveredAt: Date | null } {
  if (!answer) return { deliveryStatus: null, deliveryMessage: null, deliveredAt: null };
  return answer.ok ? { deliveryStatus: "sent", deliveryMessage: null, deliveredAt: new Date() } : { deliveryStatus: "failed", deliveryMessage: answer.message, deliveredAt: null };
}

/** The form's publication SMS settings, only if that publication belongs to this organization and brand. */
export async function formPublicationSms(organizationId: string, publicationId: string | null): Promise<PublicationSms | null> {
  if (!publicationId) return null;
  return tenantDb(organizationId).calendarPublication.findFirst({ where: { id: publicationId, deletedAt: null }, select: PUBLICATION_SMS_SELECT });
}

/**
 * Re-send a funnel's failed sign-ups (the "Retry failed sign-ups" button).
 * The original IP is not kept (only a hash), so retries send none.
 */
export async function retryFailedSmsSignups(organizationId: string, funnelId: string, limit = 200): Promise<{ tried: number; sent: number }> {
  const db = tenantDb(organizationId);
  const rows = await db.funnelSmsOptin.findMany({
    where: { funnelId, deliveryStatus: "failed" },
    orderBy: { createdAt: "asc" },
    take: limit,
    select: { id: true, phone: true, email: true, consentText: true, pageUrl: true, userAgent: true, form: { select: { listCodes: true, sourceCode: true, campaignName: true, publicationId: true } } },
  });
  const pubs = new Map<string, PublicationSms | null>();
  let sent = 0;
  for (const row of rows) {
    const pubId = row.form.publicationId;
    if (pubId && !pubs.has(pubId)) pubs.set(pubId, await formPublicationSms(organizationId, pubId));
    const answer = await deliverSmsSignup({ form: row.form, publication: pubId ? pubs.get(pubId) ?? null : null, phone: row.phone, email: row.email, consentText: row.consentText, pageUrl: row.pageUrl, ip: "", userAgent: row.userAgent ?? "" });
    if (!answer) continue;
    if (answer.ok) sent += 1;
    await db.funnelSmsOptin.updateMany({ where: { id: row.id }, data: deliveryColumns(answer) });
  }
  return { tried: rows.length, sent };
}
