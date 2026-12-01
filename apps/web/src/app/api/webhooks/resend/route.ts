import { NextResponse } from "next/server";
import { applyResendEvent } from "@/features/email-log/store";
import { parseResendEvent, verifyResendWebhook } from "@/features/email-log/webhook";
import { withBufferedBody } from "@/lib/buffered-body";

/**
 * Resend's webhook (https://app.<root>/api/webhooks/resend): delivered, bounced, complained,
 * opened and clicked events for emails in the email log. Signed with RESEND_WEBHOOK_SECRET
 * (the webhook's signing secret in Resend); anything unsigned or stale is refused.
 */
async function handlePost(request: Request) {
  const secret = process.env.RESEND_WEBHOOK_SECRET?.trim() ?? "";
  if (!secret) return NextResponse.json({ error: "Webhook is not set up." }, { status: 503 });
  if (Number(request.headers.get("content-length") ?? 0) > 256_000) return NextResponse.json({ error: "Too large." }, { status: 413 });
  const body = await request.text();
  if (body.length > 256_000) return NextResponse.json({ error: "Too large." }, { status: 413 });
  const id = request.headers.get("svix-id");
  const ok = verifyResendWebhook({
    secret,
    id,
    timestamp: request.headers.get("svix-timestamp"),
    signature: request.headers.get("svix-signature"),
    body,
  });
  if (!ok || !id) return NextResponse.json({ error: "Invalid signature." }, { status: 401 });
  const event = parseResendEvent(body);
  // Events the log doesn't track (email.sent and others) are acknowledged so Resend doesn't retry them.
  if (!event) return NextResponse.json({ ok: true, ignored: true });
  try {
    const outcome = await applyResendEvent(id, event);
    // A fresh event for an email not logged yet most likely beat its log row: ask Resend to retry it.
    if (outcome === "unknown" && Date.now() - event.occurredAt.getTime() < 2 * 60 * 1000) {
      return NextResponse.json({ error: "Email not logged yet." }, { status: 404 });
    }
    return NextResponse.json({ ok: true, outcome });
  } catch (error) {
    console.error(`[resend-webhook] ${event.type} for ${event.emailId} failed: ${error instanceof Error ? error.message : String(error)}`);
    return NextResponse.json({ error: "Could not record the event." }, { status: 500 });
  }
}

export const POST = withBufferedBody(handlePost);
