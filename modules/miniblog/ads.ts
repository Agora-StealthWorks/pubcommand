/**
 * Mini-Blog ad zones. PURE.
 *
 * A Mini-Blog keeps a list of saved ad zones: ad network codes (AdSense, Taboola,
 * Kevel or any custom snippet), called "ad zones" in the app, and an ad library
 * (custom-ads.ts). Each post then picks what fills its three slots:
 *  - the top ad, above the post card;
 *  - the content ad, wherever the writer typed the [content ad] shortcode;
 *  - the bottom ad, before or after the "Action to take" box.
 * A slot holds nothing, a custom ad set on the post itself (text ad, space ad or
 * space ad stack), an ad from the library, or one of the saved ad zones.
 *
 * Ad codes are raw HTML/script from an ad network. They are only editable with
 * miniblog.manage, never pass through the post sanitizer, and run on public
 * pages (their scripts re-created so they execute) and, in the admin, only
 * inside a sandboxed preview frame with no access to PubCommand.
 */

import { isHttpUrl } from "./site";
import { CUSTOM_AD_TYPES, CUSTOM_AD_TYPE_LABEL, customAdLinks, hasContent, parseCustomAd, type CustomAd, type CustomAdType, type LibraryAd } from "./custom-ads";

export const AD_NETWORKS = [
  { id: "adsense", label: "Google AdSense" },
  { id: "taboola", label: "Taboola" },
  { id: "kevel", label: "Kevel" },
  { id: "custom", label: "Other / custom HTML" },
] as const;

export type AdNetwork = (typeof AD_NETWORKS)[number]["id"];

export type AdCode = { id: string; name: string; network: AdNetwork; code: string };

export const MAX_AD_CODES = 20;
export const MAX_AD_CODE_LENGTH = 20_000;

/** The shortcode a writer puts in the body; the "Content ad" button inserts it. */
export const CONTENT_AD_SHORTCODE = "[content ad]";

export function networkLabel(network: string): string {
  return AD_NETWORKS.find((item) => item.id === network)?.label ?? "Custom";
}

function isNetwork(value: unknown): value is AdNetwork {
  return typeof value === "string" && AD_NETWORKS.some((item) => item.id === value);
}

/** Stored JSON → clean ad codes (unknown shapes dropped, ids unique, sizes capped). */
export function parseAdCodes(value: unknown): AdCode[] {
  if (!Array.isArray(value)) return [];
  const out: AdCode[] = [];
  const ids = new Set<string>();
  for (const raw of value) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const id = typeof item.id === "string" && /^[a-z0-9-]{1,40}$/.test(item.id) ? item.id : null;
    const name = typeof item.name === "string" ? item.name.replace(/\s+/g, " ").trim().slice(0, 80) : "";
    const code = typeof item.code === "string" ? item.code.trim().slice(0, MAX_AD_CODE_LENGTH) : "";
    if (!id || ids.has(id) || !name || !code) continue;
    ids.add(id);
    out.push({ id, name, network: isNetwork(item.network) ? item.network : "custom", code });
    if (out.length >= MAX_AD_CODES) break;
  }
  return out;
}

/**
 * What fills an ad slot: nothing, a custom ad written on the post (text, space
 * ad or space ad stack, see custom-ads.ts), an ad from the Mini-Blog's ad
 * library, or an ad zone (network code).
 */
export type AdChoice = { kind: "none" } | { kind: "custom"; type: CustomAdType } | { kind: "lib"; id: string } | { kind: "code"; id: string };

const ID = "([a-z0-9-]{1,40})";

export function parseAdChoice(value: string | null | undefined): AdChoice {
  const text = (value ?? "").trim();
  if ((CUSTOM_AD_TYPES as readonly string[]).includes(text)) return { kind: "custom", type: text as CustomAdType };
  const code = new RegExp(`^code:${ID}$`).exec(text);
  if (code) return { kind: "code", id: code[1]! };
  const lib = new RegExp(`^lib:${ID}$`).exec(text);
  if (lib) return { kind: "lib", id: lib[1]! };
  return { kind: "none" };
}

export function adChoiceValue(choice: AdChoice): string {
  if (choice.kind === "custom") return choice.type;
  if (choice.kind === "code" || choice.kind === "lib") return `${choice.kind}:${choice.id}`;
  return "none";
}

/** A submitted choice, kept only if it names a custom ad type, one of this Mini-Blog's ad zones or one of its library ads. */
export function acceptAdChoice(value: string | null | undefined, codes: readonly AdCode[], library: readonly LibraryAd[] = []): string {
  const choice = parseAdChoice(value);
  if (choice.kind === "code" && !codes.some((code) => code.id === choice.id)) return "none";
  if (choice.kind === "lib" && !library.some((ad) => ad.id === choice.id)) return "none";
  return adChoiceValue(choice);
}

/** The options a slot dropdown offers (used where a single list is wanted, e.g. agents). */
export function adChoiceOptions(codes: readonly AdCode[], library: readonly LibraryAd[] = []): { value: string; label: string }[] {
  return [
    { value: "none", label: "No ad" },
    ...CUSTOM_AD_TYPES.map((type) => ({ value: type, label: `Custom ${CUSTOM_AD_TYPE_LABEL[type].toLowerCase()}` })),
    ...library.map((ad) => ({ value: `lib:${ad.id}`, label: `${ad.name} · ad library` })),
    ...codes.map((code) => ({ value: `code:${code.id}`, label: `${code.name} · ${networkLabel(code.network)}` })),
  ];
}

/** What a slot renders: a custom or library ad, an ad zone's code, or nothing. */
export type ResolvedAd = { kind: "custom"; ad: CustomAd; libraryId: string | null } | { kind: "code"; code: AdCode } | null;

/** A slot's stored content: the text ad's text and link (columns) and the space ad / stack JSON. */
export type SlotContent = { text?: string | null; link?: string | null; custom?: unknown };

/**
 * What a slot renders: null when empty, an ad without content, or a library ad
 * or zone that no longer exists.
 */
export function resolveAd(choiceValue: string | null | undefined, content: SlotContent, codes: readonly AdCode[], library: readonly LibraryAd[] = []): ResolvedAd {
  const choice = parseAdChoice(choiceValue);
  if (choice.kind === "custom") {
    const stored = parseCustomAd(content.custom);
    // A text ad's text and link are the post's columns; its sponsor line and look are in the slot's JSON.
    const extras = stored?.type === "text" && (stored.sponsor || stored.look === "plain") ? { sponsor: stored.sponsor, look: stored.look } : {};
    const ad: CustomAd | null = choice.type === "text" ? { type: "text", text: (content.text ?? "").trim(), link: isHttpUrl(content.link) ? content.link!.trim() : null, ...extras } : stored;
    return ad && ad.type === choice.type && hasContent(ad) ? { kind: "custom", ad, libraryId: null } : null;
  }
  if (choice.kind === "lib") {
    const item = library.find((ad) => ad.id === choice.id);
    return item && hasContent(item.ad) ? { kind: "custom", ad: item.ad, libraryId: item.id } : null;
  }
  if (choice.kind === "code") {
    const code = codes.find((item) => item.id === choice.id);
    return code ? { kind: "code", code } : null;
  }
  return null;
}

/** The links a resolved ad sends readers to (tracked as Ad links on the post). */
export function resolvedAdLinks(ad: ResolvedAd): { url: string; label: string }[] {
  return ad?.kind === "custom" ? customAdLinks(ad.ad) : [];
}

const SHORTCODE_RE = /\[\s*content[\s_-]*ad\s*\]/i;
/** A paragraph that holds nothing but the shortcode (the editor wraps it in <p>). */
const SHORTCODE_PARAGRAPH_RE = /<p[^>]*>\s*\[\s*content[\s_-]*ad\s*\]\s*<\/p>/i;
const ALL_SHORTCODES_RE = /<p[^>]*>\s*\[\s*content[\s_-]*ad\s*\]\s*<\/p>|\[\s*content[\s_-]*ad\s*\]/gi;

export function hasContentAd(html: string): boolean {
  return SHORTCODE_RE.test(html);
}

/**
 * Split sanitized body HTML at the first [content ad] shortcode. Further
 * shortcodes are removed (one content ad per post). Without one, `after` is null.
 */
export function splitAtContentAd(html: string): { before: string; after: string | null } {
  const paragraph = SHORTCODE_PARAGRAPH_RE.exec(html);
  const inline = paragraph ? null : SHORTCODE_RE.exec(html);
  const match = paragraph ?? inline;
  if (!match) return { before: html, after: null };
  const before = html.slice(0, match.index);
  const after = html.slice(match.index + match[0].length).replace(ALL_SHORTCODES_RE, "");
  return { before, after };
}

/** The body with every shortcode removed (a post with no content ad picked). */
export function stripContentAd(html: string): string {
  return html.replace(ALL_SHORTCODES_RE, "");
}

/** A new ad-code id from a name, unique among the existing ones. */
export function newAdCodeId(name: string, existing: readonly AdCode[]): string {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 30) || "ad";
  let id = base;
  for (let n = 2; existing.some((code) => code.id === id); n += 1) id = `${base}-${n}`;
  return id;
}
