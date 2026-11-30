/**
 * The firewall (plan §7.2): `buildBlindRequest` is the ONLY way a reader or judge request is built.
 *
 * It accepts only what a blind reader may see: the cleaned copy (or an excerpt of it), the launch month
 * ("YYYY-MM") and the offer type. Fields are picked one by one, never spread, so anything else a caller
 * passes (a promo code, a title, pull or sales numbers, Brain notes) is dropped before the request exists.
 * Head-to-head labels never reach the model: promos are numbered 1..N in a shuffled order and mapped back.
 *
 * This file and `rubrics.ts`, `excerpts.ts`, `rubric-text.ts` must not import results, sales, reporting,
 * lessons, Brain or knowledge code or the model artifacts. `firewall.test.ts` scans the import graph.
 */
import type { AiEffort, AiInput } from "@pubcommand/ai";
import {
  excerptFileText,
  fullReadingText,
  leadCloseExcerpt,
  monthLabel,
  openingText,
  splitLead,
  type LeadCloseExcerpt,
  type OfferType,
} from "./excerpts";
import { answerSchema, RUBRIC_VERSION, R2_WEB_SUFFIX, systemFor, type ReaderPart } from "./rubrics";

export type { OfferType } from "./excerpts";

export type H2hItem = {
  /** The caller's own label (e.g. a version id). Never sent to the model. */
  label: string;
  launchMonth?: string;
  offerType?: OfferType;
  /** A lead-and-close excerpt, or cleaned copy that is cut here. */
  excerpt: LeadCloseExcerpt | string;
};

export type TranscribeInput =
  | { pdf: { base64: string } }
  | { pages: { base64: string; mediaType: "image/jpeg" | "image/png" | "image/webp" }[] };

export type BlindInput = {
  r1: { copy: string };
  r2: { copy: string; offerType: OfferType; launchMonth?: string; /** A promo being scored now: web search allowed. Never for past promos. */ current?: boolean };
  opening: { copy: string };
  lead: { copy: string };
  h2h: { items: H2hItem[]; /** Shuffle seed. Use the run number, so the two runs see different orders. */ shuffleSeed?: number };
  transcribe: TranscribeInput;
};

export type BlindRequest = {
  part: ReaderPart;
  rubricVersion: string;
  system: string;
  input: AiInput[];
  schema: Record<string, unknown>;
  effort: AiEffort;
  maxTokens: number;
  webSearch?: { maxUses: number };
  /** h2h only: caller labels in the order shown to the model (promo number i = order[i-1]). */
  order?: string[];
  /** Notes on how the input was cut (stored with the reading). */
  inputNotes: Record<string, string | number | boolean>;
};

const OFFER_TYPES: readonly OfferType[] = ["front-end", "back-end"];

function str(value: unknown, what: string): string {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${what} is required.`);
  return value;
}
function offer(value: unknown): OfferType {
  if (!OFFER_TYPES.includes(value as OfferType)) throw new Error(`Offer type must be "front-end" or "back-end".`);
  return value as OfferType;
}
function month(value: unknown): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string") throw new Error("Launch month must be text like 2025-11.");
  monthLabel(value); // throws unless YYYY-MM
  return value;
}

/** Wrap promo text so the model sees where the data starts and ends. */
function promo(body: string, attrs = ""): string {
  return `<promo${attrs}>\n${body.replace(/<\/?promo\b[^>]*>/gi, " ")}\n</promo>`;
}

/** Deterministic shuffle (mulberry32 + Fisher-Yates). */
export function shuffled<T>(items: readonly T[], seed: number): T[] {
  let a = seed >>> 0 || 1;
  const rand = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

const READER_MAX_TOKENS = 16000;

export function buildBlindRequest<P extends ReaderPart>(part: P, input: BlindInput[P]): BlindRequest {
  const raw = input as Record<string, unknown>;
  switch (part) {
    case "r1": {
      const cut = fullReadingText(str(raw.copy, "Copy"));
      return {
        part, rubricVersion: RUBRIC_VERSION.r1, system: systemFor("r1"), input: [{ type: "text", text: promo(cut.text) }],
        schema: answerSchema("r1"), effort: "medium", maxTokens: READER_MAX_TOKENS,
        inputNotes: { words: cut.words, truncated: cut.truncated },
      };
    }
    case "r2": {
      const offerType = offer(raw.offerType);
      const launchMonth = month(raw.launchMonth);
      const web = raw.current === true;
      const excerpt = leadCloseExcerpt(str(raw.copy, "Copy"));
      return {
        part, rubricVersion: RUBRIC_VERSION.r2 + (web ? R2_WEB_SUFFIX : ""), system: systemFor("r2", { web }),
        input: [{ type: "text", text: promo(excerptFileText(excerpt, offerType, launchMonth)) }],
        schema: answerSchema("r2"), effort: "medium", maxTokens: READER_MAX_TOKENS,
        ...(web ? { webSearch: { maxUses: 5 } } : {}),
        inputNotes: { hasLaunchMonth: Boolean(launchMonth), offerType, webSearch: web },
      };
    }
    case "opening": {
      const text = openingText(str(raw.copy, "Copy"));
      return {
        part, rubricVersion: RUBRIC_VERSION.opening, system: systemFor("opening"), input: [{ type: "text", text: promo(text) }],
        schema: answerSchema("opening"), effort: "low", maxTokens: READER_MAX_TOKENS, inputNotes: { words: text.split(" ").length },
      };
    }
    case "lead": {
      const lead = splitLead(str(raw.copy, "Copy"));
      return {
        part, rubricVersion: RUBRIC_VERSION.lead, system: systemFor("lead"), input: [{ type: "text", text: promo(lead.lead) }],
        schema: answerSchema("lead"), effort: "low", maxTokens: READER_MAX_TOKENS, inputNotes: { words: lead.words, endedAt: lead.endedAt },
      };
    }
    case "h2h": {
      const items = raw.items;
      if (!Array.isArray(items) || items.length < 2) throw new Error("A head-to-head group needs at least two promos.");
      const clean = (items as Record<string, unknown>[]).map((item) => {
        const ex = item.excerpt;
        const excerpt: LeadCloseExcerpt =
          typeof ex === "string"
            ? leadCloseExcerpt(str(ex, "Excerpt"))
            : { opening: str((ex as LeadCloseExcerpt | undefined)?.opening, "Excerpt opening"), closing: String((ex as LeadCloseExcerpt).closing ?? "") };
        return { label: str(item.label, "Label"), launchMonth: month(item.launchMonth), offerType: item.offerType === undefined ? undefined : offer(item.offerType), excerpt };
      });
      if (new Set(clean.map((c) => c.label)).size !== clean.length) throw new Error("Head-to-head labels must be unique.");
      const seed = typeof raw.shuffleSeed === "number" ? raw.shuffleSeed : 0;
      const ordered = seed ? shuffled(clean, seed) : clean;
      const body = ordered
        .map((c, i) => promo(excerptFileText(c.excerpt, c.offerType, c.launchMonth), ` number="${i + 1}"`))
        .join("\n\n");
      const header = `GROUP: promos ${ordered.map((_, i) => i + 1).join(", ")} (all sell the same product)`;
      return {
        part, rubricVersion: RUBRIC_VERSION.h2h, system: systemFor("h2h"), input: [{ type: "text", text: `${header}\n\n${body}` }],
        schema: answerSchema("h2h", ordered.length), effort: "medium", maxTokens: READER_MAX_TOKENS,
        order: ordered.map((c) => c.label), inputNotes: { groupSize: ordered.length, shuffleSeed: seed },
      };
    }
    case "transcribe": {
      let parts: AiInput[];
      if (raw.pdf && typeof raw.pdf === "object") {
        parts = [{ type: "pdf", base64: str((raw.pdf as { base64?: unknown }).base64, "PDF") }];
      } else if (Array.isArray(raw.pages) && raw.pages.length) {
        parts = (raw.pages as { base64?: unknown; mediaType?: unknown }[]).map((p) => {
          if (p.mediaType !== "image/jpeg" && p.mediaType !== "image/png" && p.mediaType !== "image/webp") throw new Error("Page images must be JPEG, PNG or WebP.");
          return { type: "image" as const, base64: str(p.base64, "Page image"), mediaType: p.mediaType };
        });
      } else {
        throw new Error("Transcription needs a PDF or page images.");
      }
      // Images carry no titles or file names: only the bytes go to the model.
      return {
        part, rubricVersion: RUBRIC_VERSION.transcribe, system: systemFor("transcribe"),
        input: [...parts, { type: "text", text: "Transcribe this promo." }],
        schema: answerSchema("transcribe"), effort: "medium", maxTokens: 64000, inputNotes: { parts: parts.length },
      };
    }
  }
  throw new Error(`Unknown reading part "${String(part)}".`);
}
