/**
 * The copy platform: the brief a copywriter sends to kick off a promo. Same sections as the MTARIX form
 * (Basics, The Big Idea, Fulfillment reports, The Offer, Important notes). Pure: no database, unit tested.
 *
 * Basics that are records (publication, gurus, copywriter) are ids, never names: names are read from their
 * records when the platform is shown, emailed or turned into a Word document.
 */

export const SECTION_TEXT_MAX = 4000;
export const TITLE_MAX = 200;
export const BONUS_REPORTS_MAX = 10;

/** The free-text and date fields of a platform, stored in copy_platforms.sections (JSON). */
export type PlatformSections = {
  /** A PubCommand user (the copywriter writing it). */
  copywriterUserId: string | null;
  /** An outside copywriter: a registry guru (role copywriter on the promo once sent). */
  outsideCopywriterGuruId: string | null;
  format: string;
  premise: string;
  investments: string;
  featuredReport: string;
  bonusReports: string[];
  refundPeriod: string;
  pricing: string;
  newGuarantees: string;
  /** yyyy-mm-dd or "" */
  catalystDate: string;
  cubDate: string;
  legalReviewDate: string;
  other: string;
};

export const EMPTY_SECTIONS: PlatformSections = {
  copywriterUserId: null,
  outsideCopywriterGuruId: null,
  format: "",
  premise: "",
  investments: "",
  featuredReport: "",
  bonusReports: [],
  refundPeriod: "",
  pricing: "",
  newGuarantees: "",
  catalystDate: "",
  cubDate: "",
  legalReviewDate: "",
  other: "",
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

function str(value: unknown, max = SECTION_TEXT_MAX): string {
  return typeof value === "string" ? value.replace(/\r\n/g, "\n").trim().slice(0, max) : "";
}

function date(value: unknown): string {
  const text = str(value, 10);
  if (!DATE.test(text)) return "";
  const parsed = new Date(`${text}T00:00:00Z`);
  return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== text ? "" : text;
}

function id(value: unknown): string | null {
  return isUuid(value) ? value.toLowerCase() : null;
}

/** Stored JSON (or anything) → clean sections. Unknown keys are dropped. */
export function readSections(value: unknown): PlatformSections {
  const v = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const bonuses = Array.isArray(v.bonusReports) ? v.bonusReports : [];
  return {
    copywriterUserId: id(v.copywriterUserId),
    outsideCopywriterGuruId: id(v.outsideCopywriterGuruId),
    format: str(v.format, 120),
    premise: str(v.premise),
    investments: str(v.investments),
    featuredReport: str(v.featuredReport, 500),
    bonusReports: bonuses.map((b) => str(b, 500)).filter(Boolean).slice(0, BONUS_REPORTS_MAX),
    refundPeriod: str(v.refundPeriod, 300),
    pricing: str(v.pricing),
    newGuarantees: str(v.newGuarantees),
    catalystDate: date(v.catalystDate),
    cubDate: date(v.cubDate),
    legalReviewDate: date(v.legalReviewDate),
    other: str(v.other),
  };
}

export type PlatformInput = {
  workingTitle: string;
  publicationId: string | null;
  platformDate: string;
  guruIds: string[];
  sections: PlatformSections;
};

/** A submitted platform form → clean input. `get` reads one field, `getAll` a repeated one. */
export function readPlatformForm(get: (key: string) => unknown, getAll: (key: string) => unknown[]): PlatformInput {
  const guruIds = [...new Set(getAll("guruIds").map(id).filter((g): g is string => Boolean(g)))].slice(0, 20);
  const bonusText = str(get("bonusReports"), SECTION_TEXT_MAX);
  return {
    workingTitle: str(get("workingTitle"), TITLE_MAX),
    publicationId: id(get("publicationId")),
    platformDate: date(get("platformDate")),
    guruIds,
    sections: readSections({
      copywriterUserId: get("copywriterUserId"),
      // Outside copywriters (a registry guru) have no field or check yet: never taken from a posted form.
      outsideCopywriterGuruId: null,
      format: get("format"),
      premise: get("premise"),
      investments: get("investments"),
      featuredReport: get("featuredReport"),
      // One bonus report per line.
      bonusReports: bonusText.split("\n").map((line) => line.trim()).filter(Boolean),
      refundPeriod: get("refundPeriod"),
      pricing: get("pricing"),
      newGuarantees: get("newGuarantees"),
      catalystDate: get("catalystDate"),
      cubDate: get("cubDate"),
      legalReviewDate: get("legalReviewDate"),
      other: get("other"),
    }),
  };
}

/**
 * What still has to be filled in before a platform can be sent (MTARIX's required fields: copywriter, promo title,
 * publication, premise). `hasProject`: a v2+ platform reads its title and publication from its promo.
 */
export function missingForSend(input: { workingTitle: string | null; publicationId: string | null; sections: PlatformSections; hasProject: boolean }): string[] {
  const missing: string[] = [];
  if (!input.sections.copywriterUserId && !input.sections.outsideCopywriterGuruId) missing.push("Copywriter");
  if (!input.hasProject && !input.workingTitle?.trim()) missing.push("Promo title");
  if (!input.hasProject && !input.publicationId) missing.push("Publication");
  if (!input.sections.premise.trim()) missing.push("Premise / What is the big idea?");
  return missing;
}

// ---------------------------------------------------------------------------
// The email
// ---------------------------------------------------------------------------

export const PLATFORM_EMAIL_KIND = "copy-platform";

export const PLATFORM_MERGE_FIELDS = [
  { token: "promoTitle", label: "Promo title" },
  { token: "publication", label: "Publication" },
  { token: "copywriter", label: "Copywriter" },
  { token: "gurus", label: "Guru(s)" },
  { token: "format", label: "Format" },
  { token: "premise", label: "Premise" },
  { token: "version", label: "Version (v1, v2…)" },
  { token: "senderName", label: "Who sent it" },
  { token: "brandName", label: "Brand" },
  { token: "platformLink", label: "Link to the platform in PubCommand" },
] as const;

export const DEFAULT_PLATFORM_EMAIL = {
  subject: "Copy platform: {{promoTitle}} ({{publication}}) {{version}}",
  body: [
    "Hi team,",
    "",
    "{{senderName}} sent the copy platform for a new promo. The brief is attached as a Word document.",
    "",
    "Promo: {{promoTitle}}",
    "Publication: {{publication}}",
    "Copywriter: {{copywriter}}",
    "Guru(s): {{gurus}}",
    "Format: {{format}}",
    "",
    "The big idea:",
    "{{premise}}",
    "",
    "Open it in PubCommand: {{platformLink}}",
  ].join("\n"),
};

export type PlatformEmailTemplate = { subject: string; body: string; recipients: string[] };

/** The template in effect for a brand: its saved row, or the built-in default. */
export function effectivePlatformTemplate(row: { subject?: string | null; body?: string | null; recipients?: string[] | null } | null | undefined): PlatformEmailTemplate {
  return {
    subject: row?.subject?.trim() ? row.subject : DEFAULT_PLATFORM_EMAIL.subject,
    body: row?.body?.trim() ? row.body : DEFAULT_PLATFORM_EMAIL.body,
    recipients: cleanRecipients(row?.recipients ?? []).valid,
  };
}

const TOKEN = /\{\{\s*(\w+)\s*\}\}/g;

/**
 * Replace {{token}} with its value. Unknown tokens become empty. A "Label: {{token}}" line whose tokens are all empty
 * is left out, and empty brackets ("()") disappear; runs of 3+ blank lines collapse; extra spaces trimmed per line.
 */
export function mergePlatformText(text: string, values: Record<string, string>): string {
  return text
    .split("\n")
    .flatMap((line) => {
      const keys = [...line.matchAll(TOKEN)].map((m) => m[1]!);
      const merged = line
        .replace(TOKEN, (_, key: string) => values[key] ?? "")
        .replace(/\(\s*\)/g, "")
        .replace(/[ \t]{2,}/g, " ")
        .replace(/[ \t]+$/g, "");
      if (keys.length && keys.every((k) => !values[k]?.trim()) && /^[^:]{1,40}:$/.test(merged.trim())) return [];
      return [merged];
    })
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const EMAIL = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]{2,}$/;

/** Recipients typed as a list (commas, semicolons, spaces or new lines) → unique lower-case addresses, and what was not an address. */
export function cleanRecipients(input: string | readonly string[]): { valid: string[]; invalid: string[] } {
  const parts = (typeof input === "string" ? input.split(/[\s,;]+/) : input.flatMap((item) => item.split(/[\s,;]+/))).map((p) => p.trim()).filter(Boolean);
  const valid: string[] = [];
  const invalid: string[] = [];
  for (const part of parts) {
    const address = part.replace(/^<|>$/g, "").toLowerCase();
    if (EMAIL.test(address) && address.length <= 254) {
      if (!valid.includes(address)) valid.push(address);
    } else if (!invalid.includes(part)) invalid.push(part);
  }
  return { valid: valid.slice(0, 50), invalid };
}

/** A safe file name for the Word document: "Copy platform - <title> v2.docx". */
export function platformFilename(title: string, versionNo: number | null): string {
  const clean = title.replace(/[^\p{L}\p{N} _.-]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "Promo";
  return `Copy platform - ${clean}${versionNo && versionNo > 1 ? ` v${versionNo}` : ""}.docx`;
}

/** yyyy-mm-dd → "July 22, 2026" (the Word document and email). Empty stays empty. */
export function displayDate(value: string | null | undefined): string {
  if (!value || !DATE.test(value)) return "";
  const d = new Date(`${value}T12:00:00Z`);
  return d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/** Everything the Word document shows, with names already resolved. */
export type PlatformDoc = {
  date: string;
  copywriter: string;
  promoTitle: string;
  publication: string;
  format: string;
  gurus: string[];
  sections: PlatformSections;
};

/** The lines of the Word document, in order (the docx builder only styles them). */
export type DocLine =
  | { kind: "title"; text: string }
  | { kind: "field"; label: string; value: string }
  | { kind: "heading"; text: string }
  | { kind: "paragraph"; text: string }
  | { kind: "bullet"; label?: string; text: string };

export function platformDocLines(doc: PlatformDoc): DocLine[] {
  const s = doc.sections;
  const dash = (v: string) => (v.trim() ? v.trim() : "—");
  const lines: DocLine[] = [
    { kind: "title", text: "COPY PLATFORM" },
    { kind: "field", label: "Date", value: dash(doc.date) },
    { kind: "field", label: "Copywriter", value: dash(doc.copywriter) },
    { kind: "field", label: "Promo", value: dash(doc.promoTitle) },
    { kind: "field", label: "Product", value: dash(doc.publication) },
    { kind: "field", label: "Format", value: dash(doc.format) },
  ];
  if (doc.gurus.length) lines.push({ kind: "field", label: "Guru(s)", value: doc.gurus.join(", ") });
  lines.push({ kind: "heading", text: "Premise/What is the big idea?" }, { kind: "bullet", text: dash(s.premise) });
  lines.push({ kind: "heading", text: "Investment(s)" }, { kind: "paragraph", text: dash(s.investments) });
  lines.push({ kind: "heading", text: "Fulfillment Reports" }, { kind: "field", label: "Featured report", value: dash(s.featuredReport) });
  if (s.bonusReports.length) s.bonusReports.forEach((report, i) => lines.push({ kind: "field", label: `Bonus report ${i + 1}`, value: report }));
  else lines.push({ kind: "field", label: "Bonus reports", value: "—" });
  lines.push(
    { kind: "heading", text: "The Offer" },
    { kind: "bullet", label: "Refund period", text: dash(s.refundPeriod) },
    { kind: "bullet", label: "Pricing", text: dash(s.pricing) },
    { kind: "bullet", label: "New guarantees", text: dash(s.newGuarantees) },
    { kind: "heading", text: "Important Notes" },
    { kind: "bullet", label: "Catalyst date", text: dash(displayDate(s.catalystDate)) },
    { kind: "bullet", label: "CUB date", text: dash(displayDate(s.cubDate)) },
    { kind: "bullet", label: "Legal review date", text: dash(displayDate(s.legalReviewDate)) },
    { kind: "bullet", label: "Anything else", text: dash(s.other) },
  );
  return lines;
}

/**
 * The stage a new promo project starts in: the stage named "Copy platform", else the first open stage. Never the
 * launch stage: a new project's promo is a draft, and only Go Live puts it there (as createProject refuses it).
 */
export function startStage<T extends { id: string; name: string; sortOrder: number; isClosed: boolean; isLaunch: boolean }>(stages: readonly T[]): T | null {
  const sorted = [...stages].filter((s) => !s.isLaunch).sort((a, b) => a.sortOrder - b.sortOrder);
  return sorted.find((s) => s.name.trim().toLowerCase() === "copy platform") ?? sorted.find((s) => !s.isClosed) ?? null;
}
