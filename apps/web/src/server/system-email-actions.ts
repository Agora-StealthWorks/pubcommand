"use server";

import {
  cleanRichBody,
  isSystemEmailKey,
  parseSystemEmailFromName,
  parseSystemEmailLogoWidth,
  SYSTEM_EMAIL_FROM_NAME,
  PLATFORM_PERMISSIONS,
  SYSTEM_EMAIL_LOGO_WIDTH,
  platformCan,
  renderSystemEmail,
  SYSTEM_EMAILS,
  systemEmailCopyProblem,
  type SystemEmailCopy,
  type SystemEmailKey,
} from "@pubcommand/core";
import { appendPlatformAudit } from "@pubcommand/db";
import { redirect } from "next/navigation";
import { readSession, readStaff, staffReady } from "@/lib/auth";
import { sendEmail } from "@/lib/email";
import { systemEmailFrom } from "@/lib/mail";
import { currentRequest } from "@/lib/request";
import { loadSystemEmailOverrides, saveSystemEmailCopy, saveSystemEmailLayout, SYSTEM_EMAIL_COPY_KEY } from "@/features/system-emails/store";

/** Admin → Emails: edit, reset and test PubCommand's own system emails. Super admin only. */

async function emailStaff() {
  const auth = await readSession();
  if (!auth.user || !auth.session?.mfaVerified) redirect("/2fa");
  const staff = await readStaff(auth.user.id);
  if (!staff || !staffReady(staff, auth.session) || !platformCan(staff.role, PLATFORM_PERMISSIONS.manageSystemEmails)) {
    redirect("/?error=You do not have permission.");
  }
  return { auth, staff };
}

function back(key: string, flash: { error?: string; notice?: string }): never {
  const params = new URLSearchParams({ email: key });
  if (flash.error) params.set("error", flash.error);
  if (flash.notice) params.set("notice", flash.notice);
  redirect(`/emails?${params.toString()}`);
}

function readKey(formData: FormData): SystemEmailKey {
  const key = String(formData.get("key") ?? "");
  if (!isSystemEmailKey(key)) redirect("/emails?error=Unknown email.");
  return key;
}

function readCopy(formData: FormData): SystemEmailCopy {
  const field = (name: string) => String(formData.get(name) ?? "").replace(/\r\n?/g, "\n");
  return {
    subject: field("subject").trim(),
    heading: field("heading").trim(),
    // The editor sends HTML; only the allowed tags are kept (cleanRichBody), so nothing unsafe is stored or sent.
    body: cleanRichBody(field("body")).trim(),
    buttonLabel: field("buttonLabel").trim(),
    footnote: field("footnote").trim(),
  };
}

export async function saveSystemEmail(formData: FormData) {
  const { auth } = await emailStaff();
  const key = readKey(formData);
  const copy = readCopy(formData);
  const problem = systemEmailCopyProblem(key, copy);
  if (problem) back(key, { error: problem });
  await saveSystemEmailCopy({ key, copy, actorId: auth.user.id });
  await appendPlatformAudit({
    actorId: auth.user.id,
    action: "system_email.copy.updated",
    targetType: "platform_setting",
    targetId: SYSTEM_EMAIL_COPY_KEY,
    metadata: { email: key },
  });
  back(key, { notice: `${SYSTEM_EMAILS[key].name} saved. It goes out with this copy from now on.` });
}

export async function resetSystemEmail(formData: FormData) {
  const { auth } = await emailStaff();
  const key = readKey(formData);
  await saveSystemEmailCopy({ key, copy: null, actorId: auth.user.id });
  await appendPlatformAudit({
    actorId: auth.user.id,
    action: "system_email.copy.reset",
    targetType: "platform_setting",
    targetId: SYSTEM_EMAIL_COPY_KEY,
    metadata: { email: key },
  });
  back(key, { notice: `${SYSTEM_EMAILS[key].name} is back to the default copy.` });
}

/**
 * Sends the copy in the form (saved or not) to the signed-in staff member only, with sample
 * values for the placeholders and a button that goes to the login page, never a real sign-in link.
 */
export async function sendSystemEmailTest(formData: FormData) {
  const { auth } = await emailStaff();
  const key = readKey(formData);
  const copy = readCopy(formData);
  const problem = systemEmailCopyProblem(key, copy);
  if (problem) back(key, { error: problem });
  const request = await currentRequest();
  const overrides = { [key]: copy, layout: (await loadSystemEmailOverrides()).layout };
  const message = renderSystemEmail(key, {
    link: `${request.origin}/login`,
    origin: request.origin,
    values: SYSTEM_EMAILS[key].sample,
    overrides,
  });
  const result = await sendEmail({ to: auth.user.email, from: systemEmailFrom(overrides), subject: `[Test] ${message.subject}`, html: message.html, text: message.text, log: { kind: "system_email_test" } });
  await appendPlatformAudit({
    actorId: auth.user.id,
    action: "system_email.test_sent",
    targetType: "platform_setting",
    targetId: SYSTEM_EMAIL_COPY_KEY,
    metadata: { email: key, delivery: result.status },
  });
  if (result.status === "sent") back(key, { notice: `Test sent to ${auth.user.email}. It uses the copy in the form, saved or not.` });
  if (result.status === "logged") back(key, { error: "Email is not set up on this server (RESEND_API_KEY is missing), so the test was not sent." });
  back(key, { error: `The test could not be sent. ${result.reason}` });
}

/** Admin → Emails → Layout: the From name, masthead logo width and content alignment shared by every system email. */
export async function saveSystemEmailLayoutAction(formData: FormData) {
  const { auth } = await emailStaff();
  const key = isSystemEmailKey(String(formData.get("key") ?? "")) ? String(formData.get("key")) : "sign_in";
  const logoWidth = parseSystemEmailLogoWidth(formData.get("logoWidth"));
  if (logoWidth === null) back(key, { error: `Logo width must be ${SYSTEM_EMAIL_LOGO_WIDTH.min} to ${SYSTEM_EMAIL_LOGO_WIDTH.max} pixels.` });
  const fromName = parseSystemEmailFromName(formData.get("fromName"));
  if (fromName === null) back(key, { error: `From name must be ${SYSTEM_EMAIL_FROM_NAME.max} characters or fewer, without quotes, @, < or >.` });
  const align = formData.get("align") === "center" ? "center" : "left";
  await saveSystemEmailLayout({ layout: { logoWidth, fromName, align }, actorId: auth.user.id });
  await appendPlatformAudit({
    actorId: auth.user.id,
    action: "system_email.layout.updated",
    targetType: "platform_setting",
    targetId: SYSTEM_EMAIL_COPY_KEY,
    metadata: { logoWidth, fromName, align },
  });
  back(key, { notice: `Layout saved. Every system email now comes from "${fromName}", with ${align === "center" ? "centered" : "left-aligned"} content.` });
}
