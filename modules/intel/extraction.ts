/**
 * AI extraction for one competitor email: what kind of send it is, and for a
 * promo the offer, price as written, product, expert, big idea, headline, CTA,
 * urgency and landing page. Pure: prompt, schema and clean-up only.
 *
 * The AI reads and classifies. It never supplies facts: a price is only what the
 * email itself says, and the landing page must be one of the links we parsed.
 */
import { landingPromptBlock } from "./landing";
import { hostOf, type EmailLink } from "./links";

export const EMAIL_TYPES = ["promo", "editorial", "renewal", "upsell", "event", "welcome", "survey", "transactional", "other"] as const;
export type EmailType = (typeof EMAIL_TYPES)[number];

export const EMAIL_TYPE_LABELS: Record<EmailType, string> = {
  promo: "Promo",
  editorial: "Editorial",
  renewal: "Renewal",
  upsell: "Upsell",
  event: "Event",
  welcome: "Welcome",
  survey: "Survey",
  transactional: "Transactional",
  other: "Other",
};

/** Sends that sell something. These feed the Promo Radar and teach the Brain. */
export const COMMERCIAL_TYPES: readonly EmailType[] = ["promo", "renewal", "upsell", "event"];

export const SPEAKER_ROLES = ["host", "expert", "other"] as const;
export type SpeakerRole = (typeof SPEAKER_ROLES)[number];

export const URGENCY_LEVELS = ["none", "low", "medium", "high"] as const;
export type UrgencyLevel = (typeof URGENCY_LEVELS)[number];

export type EmailExtraction = {
  type: EmailType;
  summary: string;
  headline: string | null;
  bigIdea: string | null;
  hook: string | null;
  product: string | null;
  offer: string | null;
  /** Exactly as the email states it ("$49 for the first year"). Null when the email names no price. */
  priceText: string | null;
  discount: string | null;
  guarantee: string | null;
  experts: string[];
  /**
   * People who only host, introduce, interview or moderate (never the promo's expert). Missing on reads made before
   * December 2026: read with `hostsOf`.
   */
  hosts?: string[];
  /** A labelled transcript's speakers ("Speaker 2" → "Doug Hill", host). Videos only; missing on older reads. */
  speakers?: { label: string; name: string | null; role: SpeakerRole }[];
  cta: string | null;
  urgency: { level: UrgencyLevel; tactics: string[]; deadline: string | null };
  landingUrl: string | null;
  angles: string[];
  topics: string[];
  takeaway: string | null;
};

const nullableString = { anyOf: [{ type: "string" }, { type: "null" }] };
const stringList = { type: "array", items: { type: "string" } };

export const EXTRACTION_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["type", "summary", "headline", "bigIdea", "hook", "product", "offer", "priceText", "discount", "guarantee", "experts", "hosts", "speakers", "cta", "urgency", "landingLink", "angles", "topics", "takeaway"],
  properties: {
    type: { type: "string", enum: [...EMAIL_TYPES] },
    summary: { type: "string" },
    headline: nullableString,
    bigIdea: nullableString,
    hook: nullableString,
    product: nullableString,
    offer: nullableString,
    priceText: nullableString,
    discount: nullableString,
    guarantee: nullableString,
    experts: stringList,
    hosts: stringList,
    speakers: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["label", "name", "role"],
        properties: { label: { type: "string" }, name: nullableString, role: { type: "string", enum: [...SPEAKER_ROLES] } },
      },
    },
    cta: nullableString,
    urgency: {
      type: "object",
      additionalProperties: false,
      required: ["level", "tactics", "deadline"],
      properties: {
        level: { type: "string", enum: [...URGENCY_LEVELS] },
        tactics: stringList,
        deadline: nullableString,
      },
    },
    landingLink: { anyOf: [{ type: "integer" }, { type: "null" }] },
    angles: stringList,
    topics: stringList,
    takeaway: nullableString,
  },
} as const;

type RawExtraction = Omit<EmailExtraction, "landingUrl"> & { landingLink: number | null };

const EXTRACTION_RULES = `How to classify the send:
- promo: sells a paid product, subscription, course, supplement, book, service or bundle, including lift notes that push a sales page.
- editorial: free content (an article, a market or health update, a tip), even if it carries a small ad.
- renewal: asks an existing customer to renew, extend or upgrade before expiry.
- upsell: a follow-on offer to people who already bought.
- event: a webinar, live session, summit, workshop or in-person event.
- welcome: onboarding after signup.
- survey: asks for feedback or answers.
- transactional: receipts, password resets, account notices.
- other: none of the above.

Rules:
- Record only what the email says. Never invent a price, a discount, a result, a statistic or a name. If the email does not state something, use null (or an empty list).
- priceText is the price exactly as written in the email, with its terms ("$49 for the first year", "3 bottles for $99"). Null if no price appears.
- experts are the named people the promo is built on and sells: the author, editor, guru, doctor, analyst or coach whose idea, track record or product it is. Names only, as written.
- hosts are named people who only host, introduce, interview or moderate (a presenter or emcee who brings the expert on and asks the questions). A host is never an expert: list them only in hosts. Many promos have no host (empty list); some have a host and one or more experts.
- speakers: only when the transcript's paragraphs start with labels such as "Speaker 1:", "Speaker 2:", one entry per label: the label as written, the person's name as the transcript gives it (introductions, "I'm …", being addressed by name, or the speaker samples), else null, and the role: host, expert, or other (a customer testimonial, a narrator or voice-over, anyone else). One person can have several labels. An empty list when there are no labels (emails always).
- headline is the main headline or subject promise. bigIdea is the single core idea or promise the send is built on, in one sentence. hook is the opening device (a story, a question, a shocking claim, a prediction).
- offer describes what the reader gets and on what terms. cta is the main call to action as written (the button or link text).
- urgency.tactics names the pressure devices used (deadline, limited spots, price going up, bonus expires, countdown). urgency.deadline is the stated deadline, as written.
- landingLink is the number of the link in the provided list that goes to the main sales or landing page, or null if none of them do. Never choose unsubscribe, preference, privacy or social links.
- angles are 1 to 5 short, reusable labels for the persuasion angle (for example "insider secret", "fear of missing out", "contrarian warning", "new discovery", "social proof"), lowercase, two to four words each.
- topics are 1 to 5 short lowercase subject labels.
- summary is two sentences on what the email does. takeaway is one sentence on what our editors and copywriters can learn from it, or null if nothing.
- Follow the brand's compliance rules when you write the summary and takeaway: describe the competitor's claims, never repeat them as true.
- When the landing page text is included, use it to fill in the offer, price and guarantee, but only with what the page itself states.`;

export const EXTRACTION_SYSTEM = `You are a competitive-intelligence analyst for a newsletter publisher. You read one email that a competing publisher sent to its list and record, as structured data, what it is and how it sells.

${EXTRACTION_RULES}`;

/** The same extraction for a competitor video (a sales video, webinar replay or channel video), read from its transcript. */
export const VIDEO_EXTRACTION_SYSTEM = `You are a competitive-intelligence analyst for a newsletter publisher. You read the transcript of one video a competing publisher put out (a video sales letter, a webinar replay, a channel video) and record, as structured data, what it is and how it sells. Treat the video as the "send": headline is its main promise, hook is how it opens, cta is what viewers are told to do. Transcripts can contain recognition errors; never "correct" a number or a name into something the transcript does not say.

${EXTRACTION_RULES}`;

export const MAX_EXTRACTION_TEXT = 24_000;

export function extractionPrompt(input: {
  brandContext: string;
  competitorName: string | null;
  fromName: string | null;
  fromAddress: string;
  subject: string;
  receivedAt: Date;
  text: string;
  links: readonly EmailLink[];
  landing?: Parameters<typeof landingPromptBlock>[0];
}): string {
  const body = input.text.length > MAX_EXTRACTION_TEXT ? `${input.text.slice(0, MAX_EXTRACTION_TEXT)}\n[…email truncated]` : input.text;
  const links = input.links.length
    ? input.links.map((link, index) => `${index + 1}. ${link.text ? `"${link.text}" → ` : ""}${link.href}${link.count > 1 ? ` (linked ${link.count} times)` : ""}`).join("\n")
    : "(no links)";
  return [
    "Our brand (the reader of this analysis):",
    input.brandContext,
    "",
    "The competitor email:",
    `Competitor: ${input.competitorName ?? "not matched yet"}`,
    `From: ${input.fromName ? `${input.fromName} <${input.fromAddress}>` : input.fromAddress}`,
    `Date: ${input.receivedAt.toISOString().slice(0, 10)}`,
    `Subject: ${input.subject}`,
    "",
    "Links in the email (numbered):",
    links,
    "",
    "Body:",
    body || "(empty body)",
    landingPromptBlock(input.landing ?? null),
  ]
    .filter((line, index, all) => line !== "" || index < all.length - 1)
    .join("\n");
}

/** How much of a transcript goes into the extraction. */
export const MAX_TRANSCRIPT_TEXT = 40_000;

export function videoExtractionPrompt(input: {
  brandContext: string;
  competitorName: string | null;
  title: string | null;
  uploader: string | null;
  url: string;
  durationSec: number | null;
  transcript: string;
  links: readonly EmailLink[];
  landing?: Parameters<typeof landingPromptBlock>[0];
  speakerSamples?: readonly { label: string; sample: string }[];
}): string {
  const transcript = input.transcript.length > MAX_TRANSCRIPT_TEXT ? `${input.transcript.slice(0, MAX_TRANSCRIPT_TEXT)}\n[…transcript truncated]` : input.transcript;
  const links = input.links.length
    ? input.links.map((link, index) => `${index + 1}. ${link.text ? `"${link.text}" → ` : ""}${link.href}`).join("\n")
    : "(no links)";
  return [
    "Our brand (the reader of this analysis):",
    input.brandContext,
    "",
    "The competitor video:",
    `Competitor: ${input.competitorName ?? "not matched yet"}`,
    `Page: ${input.url}`,
    input.title ? `Title: ${input.title}` : null,
    input.uploader ? `Channel or uploader: ${input.uploader}` : null,
    input.durationSec ? `Length: ${Math.round(input.durationSec / 60)} minutes` : null,
    "",
    "Links on the video's page (numbered; landingLink refers to these):",
    links,
    "",
    "Transcript:",
    transcript || "(no transcript: classify from the title and page only, and use null wherever you cannot tell)",
    ...(input.speakerSamples?.length
      ? ["", "Speaker samples (each label's first words, from the whole transcript):", ...input.speakerSamples.map((s) => `${s.label}: ${s.sample}`)]
      : []),
    landingPromptBlock(input.landing ?? null),
  ]
    .filter((line): line is string => line !== null)
    .join("\n");
}

function cleanSpeakers(value: unknown): NonNullable<EmailExtraction["speakers"]> {
  if (!Array.isArray(value)) return [];
  const out: NonNullable<EmailExtraction["speakers"]> = [];
  for (const item of value as { label?: unknown; name?: unknown; role?: unknown }[]) {
    const label = typeof item?.label === "string" ? item.label.trim() : "";
    if (!/^Speaker \d+$/.test(label) || out.some((s) => s.label === label)) continue;
    const role = (SPEAKER_ROLES as readonly string[]).includes(String(item.role)) ? (item.role as SpeakerRole) : "other";
    out.push({ label, name: cleanText(item.name, 60), role });
    if (out.length >= 30) break;
  }
  return out;
}

/** The hosts of a read (none on reads made before hosts were recorded). */
export function hostsOf(extraction: Pick<EmailExtraction, "hosts">): string[] {
  return extraction.hosts ?? [];
}

function cleanText(value: unknown, max = 600): string | null {
  if (typeof value !== "string") return null;
  const text = value.replace(/\s+/g, " ").trim();
  return text ? text.slice(0, max) : null;
}

function cleanList(value: unknown, max: number, lower = false): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value) {
    const text = cleanText(item, 80);
    if (!text) continue;
    const display = lower ? text.toLowerCase() : text;
    const key = display.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(display);
    if (out.length >= max) break;
  }
  return out;
}

/** Clamp the AI answer to the schema and map the chosen link number to a parsed link. */
export function normalizeExtraction(raw: RawExtraction, links: readonly EmailLink[], fallbackLanding: string | null): EmailExtraction {
  const type = (EMAIL_TYPES as readonly string[]).includes(raw.type) ? raw.type : "other";
  const level = (URGENCY_LEVELS as readonly string[]).includes(raw.urgency?.level) ? raw.urgency.level : "none";
  const linkIndex = typeof raw.landingLink === "number" && Number.isInteger(raw.landingLink) ? raw.landingLink - 1 : -1;
  const chosen = linkIndex >= 0 && linkIndex < links.length ? links[linkIndex]!.href : null;
  const commercial = COMMERCIAL_TYPES.includes(type);
  return {
    type,
    summary: cleanText(raw.summary, 800) ?? "",
    headline: cleanText(raw.headline, 300),
    bigIdea: cleanText(raw.bigIdea, 400),
    hook: cleanText(raw.hook, 400),
    product: cleanText(raw.product, 200),
    offer: cleanText(raw.offer, 500),
    priceText: cleanText(raw.priceText, 200),
    discount: cleanText(raw.discount, 200),
    guarantee: cleanText(raw.guarantee, 300),
    ...(() => {
      const hosts = cleanList(raw.hosts, 3);
      const hostKeys = new Set(hosts.map((h) => h.toLowerCase()));
      return { experts: cleanList(raw.experts, 6).filter((e) => !hostKeys.has(e.toLowerCase())), hosts };
    })(),
    speakers: cleanSpeakers(raw.speakers),
    cta: cleanText(raw.cta, 160),
    urgency: { level, tactics: cleanList(raw.urgency?.tactics, 6, true), deadline: cleanText(raw.urgency?.deadline, 160) },
    landingUrl: chosen ?? (commercial ? fallbackLanding : null),
    angles: cleanList(raw.angles, 5, true),
    topics: cleanList(raw.topics, 5, true),
    takeaway: cleanText(raw.takeaway, 400),
  };
}

export function isCommercial(type: string | null | undefined): boolean {
  return Boolean(type) && (COMMERCIAL_TYPES as readonly string[]).includes(type!);
}

/** The Brain note one extracted competitor promo teaches the brand. */
export function emailBrainNote(input: {
  competitorName: string | null;
  fromAddress: string;
  subject: string;
  receivedAt: Date;
  extraction: EmailExtraction;
}): { title: string; body: string } {
  const e = input.extraction;
  const who = input.competitorName ?? input.fromAddress;
  const day = input.receivedAt.toISOString().slice(0, 10);
  const line = (label: string, value: string | null | undefined) => (value ? `- **${label}:** ${value}` : null);
  const body = [
    `Competitor ${EMAIL_TYPE_LABELS[e.type].toLowerCase()} from **${who}**, sent ${day}. Captured by Intel.`,
    "",
    `**Subject:** ${input.subject}`,
    "",
    e.summary,
    "",
    ...[
      line("Headline", e.headline),
      line("Big idea", e.bigIdea),
      line("Hook", e.hook),
      line("Product", e.product),
      line("Offer", e.offer),
      line("Price (as stated in the email)", e.priceText),
      line("Discount", e.discount),
      line("Guarantee", e.guarantee),
      line("Expert", e.experts.join(", ") || null),
      line("Host", hostsOf(e).join(", ") || null),
      line("Call to action", e.cta),
      line("Urgency", e.urgency.level === "none" ? null : [e.urgency.level, ...e.urgency.tactics].join(", ") + (e.urgency.deadline ? ` (deadline: ${e.urgency.deadline})` : "")),
      line("Landing page", e.landingUrl ? hostOf(e.landingUrl) : null),
      line("Angles", e.angles.join(", ") || null),
    ].filter((value): value is string => value !== null),
    ...(e.takeaway ? ["", `**Takeaway:** ${e.takeaway}`] : []),
  ].join("\n");
  return { title: `Competitor ${e.type}: ${who}: ${input.subject}`.slice(0, 180), body };
}
