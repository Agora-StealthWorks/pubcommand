/**
 * Waitlist email validation, and SMS opt-in forms (phone + consent). PURE.
 *
 * There is no SMS provider yet: these forms only capture consent the way a
 * carrier audit expects (the exact text shown, when, and from which page).
 * Phone parsing is shared with Mini-Blog (which has no SMS sign-up of its own).
 */
import { normalizePhone, type ConsentSite } from "../miniblog/sms";

export { formatPhone, maskPhone, normalizePhone } from "../miniblog/sms";

export function isValidEmail(value: string): boolean {
  return value.length <= 254 && /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[a-z]{2,}$/i.test(value);
}

/**
 * The standard consent sentence shown next to the checkbox. It is stored with
 * every opt-in, so a later edit to the form never rewrites what someone agreed to.
 */
export function standardConsent(site: ConsentSite): string {
  const program = site.programName.trim() || "text alerts";
  const company = site.companyName.trim() || "us";
  const frequency = site.messageFrequency.trim() || "Message frequency varies";
  const parts = [
    `By checking this box, I agree to receive recurring automated marketing text messages from ${company} (${program}) at the number provided.`,
    "Consent is not a condition of any purchase.",
    `${frequency.replace(/\.$/, "")}.`,
    "Msg & data rates may apply.",
    "Reply STOP to cancel or HELP for help" + (site.helpContact.trim() ? ` (or contact ${site.helpContact.trim()})` : "") + ".",
  ];
  const links = [site.privacyUrl ? `Privacy Policy: ${site.privacyUrl}` : null, site.termsUrl ? `Terms: ${site.termsUrl}` : null].filter(Boolean);
  if (links.length) parts.push(`${links.join(". ")}.`);
  return parts.join(" ");
}

export type OptinInput = { phone: string; consentChecked: boolean; shownConsent: string; honeypot: string };

/**
 * Validate one SMS sign-up against the CURRENT consent text. A form rendered
 * before an edit (different text) is refused so the stored text is always what
 * the person actually saw.
 */
export function captureOptin(input: OptinInput, currentConsent: string): { ok: true; record: { phone: string; consentText: string } } | { ok: false; error: string; spam?: boolean } {
  if (input.honeypot.trim()) return { ok: false, error: "Thanks!", spam: true };
  const phone = normalizePhone(input.phone);
  if (!phone) return { ok: false, error: "Enter a valid mobile number, including the area code." };
  if (!input.consentChecked) return { ok: false, error: "Check the box to agree to receive text messages." };
  if (input.shownConsent.trim() !== currentConsent.trim()) return { ok: false, error: "This page was updated. Please review the terms and try again." };
  return { ok: true, record: { phone, consentText: currentConsent } };
}

export type SmsFormConsent = ConsentSite & { customConsent: string };

/** The exact consent text under the form: the custom wording, or the standard one. Whitespace is collapsed so what is stored equals what was shown. */
export function smsConsentText(form: SmsFormConsent): string {
  const custom = form.customConsent.replace(/\s+/g, " ").trim();
  return custom || standardConsent(form);
}

/** What a form is missing before it can sign anyone up (warnings in the builder). */
export function smsFormProblems(form: SmsFormConsent): string[] {
  const out: string[] = [];
  if (!form.customConsent.trim()) {
    if (!form.companyName.trim()) out.push("Add the company name the texts come from.");
    if (!form.programName.trim()) out.push("Name the text program (e.g. “VIP Text Alerts”).");
  }
  if (!form.privacyUrl) out.push("Add a privacy policy link.");
  if (!form.termsUrl) out.push("Add an SMS terms link.");
  return out;
}

export type SmsSubmission = {
  phone: string;
  email: string;
  consentChecked: boolean;
  shownConsent: string;
  honeypot: string;
};

/**
 * Validate one SMS signup against the form's CURRENT consent text (a page
 * rendered before an edit is refused). Email is optional unless the form asks.
 */
export function captureSmsOptin(input: SmsSubmission, form: SmsFormConsent & { collectEmail: boolean }): { ok: true; phone: string; email: string | null; consentText: string } | { ok: false; error: string; spam?: boolean } {
  const email = input.email.trim().toLowerCase().slice(0, 254);
  if (form.collectEmail && email && !isValidEmail(email)) return { ok: false, error: "Enter a valid email address." };
  const result = captureOptin({ phone: input.phone, consentChecked: input.consentChecked, shownConsent: input.shownConsent.replace(/\s+/g, " "), honeypot: input.honeypot }, smsConsentText(form));
  if (!result.ok) return result;
  return { ok: true, phone: result.record.phone, email: form.collectEmail && email ? email : null, consentText: result.record.consentText };
}

/** Is this a phone number we could text? (For the export and the form hint.) */
export function validPhone(value: string): boolean {
  return normalizePhone(value) !== null;
}

// ---------------------------------------------------------------------------
// Sending sign-ups to a publication's SMS system (Publication Setup → Integrations).
//
// Same contract as the Oxford Group "OG SMS Signup" WordPress plugin and OxfordHub PLF:
//   POST <apiUrl> JSON { system, phoneNumber: "1"+10 digits, emailAddress, sourceUrl,
//     consentText, sourceCode, campaignName, ipAddress, userAgent, listCode | listCodes[] }
//   → HTTP 200 { status: "success" | "failed", message }
// Each publication holds its own settings; nothing is platform-wide.

// There are no defaults: a publication sends nothing until its own settings are saved.

/** A publication's SMS signup settings (calendar_publications.sms_*). */
export type PublicationSms = {
  smsEnabled: boolean;
  smsApiUrl: string | null;
  smsSystem: string | null;
  smsListCodes: string | null;
  smsSourceCode: string | null;
  smsCampaignName: string | null;
};

/** A form's per-form overrides (empty = the publication's). */
export type FormSmsOverrides = { listCodes: string; sourceCode: string; campaignName: string };

export function listCodesOf(raw: string | null | undefined): string[] {
  return [...new Set(String(raw ?? "").split(",").map((code) => code.trim()).filter(Boolean))];
}

/** Only https, and never a bare IP or localhost (the server posts here). */
export function isSmsApiUrl(value: string): boolean {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) return false;
    const host = url.hostname.toLowerCase();
    return host.includes(".") && !/^[\d.]+$/.test(host) && !host.startsWith("[") && host !== "localhost" && !host.endsWith(".localhost") && !host.endsWith(".internal") && !host.endsWith(".local");
  } catch {
    return false;
  }
}

/** What a publication's SMS settings are missing before they can send (empty = ready). */
export function publicationSmsProblems(pub: PublicationSms): string[] {
  const out: string[] = [];
  if (!pub.smsApiUrl || !isSmsApiUrl(pub.smsApiUrl)) out.push("Add the SMS signup API address (https).");
  if (!pub.smsSystem?.trim()) out.push("Add the system (e.g. iterablev2).");
  if (!listCodesOf(pub.smsListCodes).length) out.push("Add at least one default list code.");
  return out;
}

/** Is this publication switched on and complete? */
export function publicationSmsReady(pub: PublicationSms | null | undefined): pub is PublicationSms {
  return !!pub && pub.smsEnabled && publicationSmsProblems(pub).length === 0;
}

/** The values one form sends with: its overrides, else the publication's defaults. */
export function effectiveSmsTarget(pub: PublicationSms, form: FormSmsOverrides): { apiUrl: string; system: string; listCodes: string[]; sourceCode: string; campaignName: string } {
  const formCodes = listCodesOf(form.listCodes);
  return {
    apiUrl: pub.smsApiUrl ?? "",
    system: (pub.smsSystem ?? "").trim(),
    listCodes: formCodes.length ? formCodes : listCodesOf(pub.smsListCodes),
    sourceCode: form.sourceCode.trim() || (pub.smsSourceCode ?? "").trim(),
    campaignName: form.campaignName.trim() || (pub.smsCampaignName ?? "").trim(),
  };
}

/** ?sourcecode= / ?campaignname= on the page's address override the form's values, as on the plugin. */
export function pageOverrides(pageUrl: string | null | undefined): { sourceCode?: string; campaignName?: string } {
  try {
    const params = new URL(String(pageUrl ?? "")).searchParams;
    const sourceCode = params.get("sourcecode")?.trim().slice(0, 60);
    const campaignName = params.get("campaignname")?.trim().slice(0, 120);
    return { ...(sourceCode ? { sourceCode } : {}), ...(campaignName ? { campaignName } : {}) };
  } catch {
    return {};
  }
}

/** The JSON body the SMS signup API expects. `phone` is E.164 (+1XXXXXXXXXX). */
export function smsSignupPayload(
  target: ReturnType<typeof effectiveSmsTarget>,
  visitor: { phone: string; email: string | null; consentText: string; sourceUrl: string; ip: string; userAgent: string; sourceCode?: string; campaignName?: string },
): Record<string, unknown> {
  const digits = visitor.phone.replace(/\D/g, "");
  return {
    system: target.system,
    phoneNumber: digits.length === 10 ? `1${digits}` : digits,
    emailAddress: visitor.email ?? "",
    sourceUrl: visitor.sourceUrl,
    consentText: visitor.consentText,
    sourceCode: visitor.sourceCode || target.sourceCode,
    campaignName: visitor.campaignName || target.campaignName,
    ipAddress: visitor.ip,
    ...(visitor.userAgent ? { userAgent: visitor.userAgent } : {}),
    ...(target.listCodes.length > 1 ? { listCodes: target.listCodes } : { listCode: target.listCodes[0] ?? "" }),
  };
}

/** Read the API's answer: success only on { status: "success" } (it answers HTTP 200 with status "failed" on errors). */
export function readSmsSignupAnswer(httpOk: boolean, body: unknown): { ok: true } | { ok: false; message: string } {
  const answer = body && typeof body === "object" ? (body as { status?: unknown; message?: unknown }) : {};
  if (httpOk && answer.status === "success") return { ok: true };
  const message = typeof answer.message === "string" && answer.message.trim() ? answer.message.trim().slice(0, 300) : "The SMS system did not accept the sign-up.";
  return { ok: false, message };
}

export type PublicationSmsStatus = "connected" | "incomplete" | "not_set_up";

/** connected = on and complete; incomplete = something entered (or switched on) but not ready; not_set_up = nothing entered. */
export function publicationSmsStatus(pub: PublicationSms): PublicationSmsStatus {
  if (publicationSmsReady(pub as PublicationSms | null)) return "connected";
  const entered = [pub.smsApiUrl, pub.smsSystem, pub.smsListCodes].some((v) => (v ?? "").trim());
  return pub.smsEnabled || entered ? "incomplete" : "not_set_up";
}
