/**
 * Mini-Blog custom ads and the ad library. PURE.
 *
 * A post has three ad slots: top (above the post), content (where the body has
 * [content ad]) and bottom (before or after the "Action to take" box). Each slot
 * holds (see `ads.ts` → parseAdChoice):
 *  - none;
 *  - a custom ad written on the post: `text` (the T-Letter grey box; its text and
 *    link live in the post's `<slot>_ad_text` / `<slot>_ad_link` columns), `space`
 *    (headline, image, short text, link, optional button) or `stack` (a header and
 *    up to 4 small space ads), whose content lives in `<slot>_ad_custom` (JSON);
 *  - `lib:<id>`: an ad from the Mini-Blog's ad library (`text_sites.ad_library`),
 *    the one record of that ad: editing it changes every post that uses it;
 *  - `code:<id>`: an ad zone (ad network code, `text_sites.ad_codes`).
 *
 * Images are uploads stored on the Mini-Blog (funnel_assets, kind post_image)
 * and referenced by id; they are served at `/b/<site>/asset/<id>`.
 */

import { extractLinks } from "./links";

export const AD_SLOTS = ["top", "content", "bottom"] as const;
export type AdSlot = (typeof AD_SLOTS)[number];

export const SLOT_LABEL: Record<AdSlot, string> = { top: "Top ad", content: "Content ad", bottom: "Bottom ad" };

export const CUSTOM_AD_TYPES = ["text", "space", "ribbon", "stack"] as const;
export type CustomAdType = (typeof CUSTOM_AD_TYPES)[number];
export const CUSTOM_AD_TYPE_LABEL: Record<CustomAdType, string> = { text: "Text ad", space: "Space ad", ribbon: "Ribbon space ad", stack: "Space ad stack" };

export const BOTTOM_POSITIONS = ["before", "after"] as const;
export type BottomPosition = (typeof BOTTOM_POSITIONS)[number];

export const MAX_STACK_ITEMS = 4;
export const MAX_LIBRARY_ADS = 100;

export type SpaceItem = { headline: string; imageId: string | null; text: string; link: string | null };
/** How a text ad looks: the light-grey box, or a plain bold link on its own line (no box). */
export const TEXT_AD_LOOKS = ["box", "plain"] as const;
export type TextAdLook = (typeof TEXT_AD_LOOKS)[number];
/**
 * The text ad. Its text and link live in the post's columns; `sponsor` ("Daily Health Digital",
 * shown as "[Sponsored by …]" after the text) and `look` live in the slot's custom JSON.
 * Both are optional: older text ads have neither.
 */
export type TextAdContent = { type: "text"; text: string; link: string | null; sponsor?: string; look?: TextAdLook };
/**
 * top: headline, then the image, then the text and link/button. side: the image on the right
 * of the text (like a stack item). left: headline across the top, then the image on the left
 * with the text wrapping around it, then the button.
 */
export const SPACE_LAYOUTS = ["top", "side", "left"] as const;
export type SpaceLayout = (typeof SPACE_LAYOUTS)[number];
export const AD_ALIGNS = ["left", "center", "right"] as const;
export type AdAlign = (typeof AD_ALIGNS)[number];
/** Headline and text font sizes (px) the editor offers; null = the default (19 / 15). */
export const HEADLINE_SIZES = [16, 19, 23, 28, 34] as const;
export const TEXT_SIZES = [13, 15, 17, 19] as const;
export const DEFAULT_HEADLINE_SIZE = 19;
export const DEFAULT_TEXT_SIZE = 15;

/**
 * A space ad's or stack's own style. Colors (#rrggbb): background and border of
 * the box behind it, and its link color (headline, "Details here", stack header).
 * The headline's (and stack header's) alignment, and the headline and text sizes.
 * null = the page's own look.
 */
export type AdBox = {
  bg: string | null;
  border: string | null;
  /** Border thickness in px (1–6); null = 2. */
  borderWidth: number | null;
  linkColor: string | null;
  /** The space ad's button color; null = the page's button color. */
  buttonColor: string | null;
  /** Headline, subheadline and button (body text stays left). */
  align: AdAlign;
  headlineSize: number | null;
  textSize: number | null;
};
export const DEFAULT_AD_STYLE: AdBox = { bg: null, border: null, borderWidth: null, linkColor: null, buttonColor: null, align: "left", headlineSize: null, textSize: null };
export const BORDER_WIDTHS = [1, 2, 3, 4, 6] as const;
export const DEFAULT_BORDER_WIDTH = 2;

/** The style part of a space ad or stack (to carry it over when the type changes). */
export function adStyle(ad: AdBox): AdBox {
  return { bg: ad.bg, border: ad.border, borderWidth: ad.borderWidth, linkColor: ad.linkColor, buttonColor: ad.buttonColor, align: ad.align, headlineSize: ad.headlineSize, textSize: ad.textSize };
}

function size(value: unknown, min: number, max: number): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : null;
}
/** button: null = a "Details here" link after the text; text = a button under it. */
/**
 * html: the text written in the rich-text editor (bold, italic, colors, alignment, lists,
 * links). It replaces `text` when set; `text` is the older plain text with light markup
 * (see adTextParagraphs), still read for ads written before the editor. The HTML is NOT
 * cleaned here (this module is pure): the web app runs the rich-text sanitizer on save and
 * before every render (`features/miniblog/ad-html.ts`).
 */
/** How wide a space ad's button is: fit its text, about two thirds of the ad, or the whole width. */
export const BUTTON_WIDTHS = ["auto", "wide", "full"] as const;
export type ButtonWidth = (typeof BUTTON_WIDTHS)[number];

/** eyebrow: a small label above the headline ("Sponsored", "Advertisement"); "" = none. */
export type SpaceAdContent = { type: "space"; eyebrow: string; buttonWidth: ButtonWidth; buttonSize: "normal" | "large"; headline: string; subhead: string; imageId: string | null; text: string; html: string; link: string | null; button: string | null; layout: SpaceLayout } & AdBox;
export const MAX_AD_HTML = 8000;
export type StackAdContent = { type: "stack"; header: string; items: SpaceItem[] } & AdBox;
/**
 * A ribbon space ad: a news-card style link. Headline and a short line of text on the left,
 * a small source line under them (optional icon and name, like "Washington Examiner"), and a
 * square image on the right. The whole card is one link.
 */
export type RibbonAdContent = { type: "ribbon"; headline: string; text: string; source: string; sourceIconId: string | null; imageId: string | null; link: string | null } & AdBox;

export type CustomAd = TextAdContent | SpaceAdContent | RibbonAdContent | StackAdContent;

export type LibraryAd = { id: string; name: string; ad: CustomAd };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function line(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

function block(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/\r\n?/g, "\n").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, max) : "";
}

/** An absolute http(s) link, or null. */
export function cleanLink(value: unknown): string | null {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text || text.length > 2000 || /\s/.test(text)) return null;
  try {
    const url = new URL(text);
    return (url.protocol === "http:" || url.protocol === "https:") && !url.username && !url.password && url.hostname ? text : null;
  } catch {
    return null;
  }
}

/** "#1A2b3c" → "#1a2b3c"; anything else → null. */
export function cleanColor(value: unknown): string | null {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value.trim()) ? value.trim().toLowerCase() : null;
}

function box(ad: Record<string, unknown>): AdBox {
  return {
    bg: cleanColor(ad.bg),
    border: cleanColor(ad.border),
    borderWidth: borderWidth(ad.borderWidth),
    linkColor: cleanColor(ad.linkColor),
    buttonColor: cleanColor(ad.buttonColor),
    align: (AD_ALIGNS as readonly unknown[]).includes(ad.align) ? (ad.align as AdAlign) : "left",
    headlineSize: size(ad.headlineSize, 12, 48),
    textSize: size(ad.textSize, 11, 28),
  };
}

/** The nearest offered thickness (BORDER_WIDTHS), or null. */
function borderWidth(value: unknown): number | null {
  const n = size(value, 1, 6);
  return n === null ? null : BORDER_WIDTHS.reduce((best, width) => (Math.abs(width - n) < Math.abs(best - n) ? width : best), BORDER_WIDTHS[0]);
}

function imageId(value: unknown): string | null {
  return typeof value === "string" && UUID.test(value) ? value.toLowerCase() : null;
}

function spaceItem(raw: unknown): SpaceItem | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Record<string, unknown>;
  const out = { headline: line(item.headline, 200), imageId: imageId(item.imageId), text: block(item.text, 600), link: cleanLink(item.link) };
  return out.headline || out.text || out.imageId ? out : null;
}

/** Stored or submitted JSON → a clean custom ad of the given type; null when it is not one. */
export function parseCustomAd(raw: unknown): CustomAd | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const ad = raw as Record<string, unknown>;
  if (ad.type === "text") return { type: "text", text: block(ad.text, 400), link: cleanLink(ad.link), sponsor: line(ad.sponsor, 80), look: ad.look === "plain" ? "plain" : "box" };
  if (ad.type === "ribbon") {
    return { type: "ribbon", headline: line(ad.headline, 200), text: block(ad.text, 400), source: line(ad.source, 80), sourceIconId: imageId(ad.sourceIconId), imageId: imageId(ad.imageId), link: cleanLink(ad.link), ...box(ad) };
  }
  if (ad.type === "space") {
    const item = spaceItem(ad);
    const layout = (SPACE_LAYOUTS as readonly unknown[]).includes(ad.layout) ? (ad.layout as SpaceLayout) : "top";
    const html = typeof ad.html === "string" && htmlText(ad.html) ? ad.html.trim().slice(0, MAX_AD_HTML) : "";
    return { type: "space", eyebrow: line(ad.eyebrow, 40), buttonWidth: (BUTTON_WIDTHS as readonly unknown[]).includes(ad.buttonWidth) ? (ad.buttonWidth as ButtonWidth) : "auto", buttonSize: ad.buttonSize === "large" ? "large" : "normal", headline: item?.headline ?? "", subhead: line(ad.subhead, 200), imageId: item?.imageId ?? null, text: html ? "" : (item?.text ?? ""), html, link: item?.link ?? null, button: line(ad.button, 60) || null, layout, ...box(ad) };
  }
  if (ad.type === "stack") {
    const items = (Array.isArray(ad.items) ? ad.items : []).map(spaceItem).filter((item): item is SpaceItem => Boolean(item)).slice(0, MAX_STACK_ITEMS);
    return { type: "stack", header: line(ad.header, 80), items, ...box(ad) };
  }
  return null;
}

/** A piece of ad text: plain, **bold**, *italic*, or [words] linking to the ad's link. */
export type AdTextRun = { text: string; bold: boolean; italic: boolean; link: boolean };

/**
 * Ad text → paragraphs of runs. A blank line starts a new paragraph; a single line
 * break stays a line break ("\n" inside a run). Light markup only, never HTML:
 * `**bold**`, `*italic*`, `***both***` (bold and italic can sit inside each other)
 * and `[words]`, which links those words to the ad's own link (tracked like the
 * headline; a Markdown-style `(https://…)` right after it is dropped, since every
 * link in an ad goes to the ad's link).
 *
 * Stars only format when they hug the words: an opening star is followed by a
 * non-space and a closing one follows a non-space, so footnote stars ("312%* in
 * 2024", "*Results not typical") and "5 * 3" stay as typed, as does any marker
 * without a partner.
 */
export function adTextParagraphs(text: string): AdTextRun[][] {
  return text
    .split(/\n[ \t]*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
    .map(paragraphRuns);
}

type Token = { kind: "text"; text: string } | { kind: "star"; text: string; len: number; open: boolean; close: boolean; role: "open" | "close" | null } | { kind: "bracket"; text: string; role: "open" | "close" | null };

function paragraphRuns(paragraph: string): AdTextRun[] {
  const tokens: Token[] = [];
  const pattern = /\*+|\[|\](?:\(https?:\/\/[^\s)]*\))?/g;
  let last = 0;
  for (let match = pattern.exec(paragraph); match; match = pattern.exec(paragraph)) {
    if (match.index > last) tokens.push({ kind: "text", text: paragraph.slice(last, match.index) });
    const value = match[0];
    if (value[0] === "*") {
      const before = paragraph[match.index - 1];
      const after = paragraph[match.index + value.length];
      tokens.push({ kind: "star", text: value, len: value.length, open: after !== undefined && !/\s/.test(after), close: before !== undefined && !/\s/.test(before), role: null });
    } else tokens.push({ kind: "bracket", text: value, role: null });
    last = match.index + value.length;
  }
  if (last < paragraph.length) tokens.push({ kind: "text", text: paragraph.slice(last) });

  // Pair the stars (same length, innermost first) and the brackets; anything left over is plain text.
  const stars: number[] = [];
  let bracket = -1;
  tokens.forEach((token, index) => {
    if (token.kind === "bracket") {
      if (token.text === "[") bracket = index;
      else if (bracket >= 0) {
        (tokens[bracket] as { role: "open" | "close" | null }).role = "open";
        token.role = "close";
        bracket = -1;
      }
      return;
    }
    if (token.kind !== "star" || token.len > 3) return;
    if (token.close) {
      let at = stars.length - 1;
      while (at >= 0 && (tokens[stars[at]!] as { len: number }).len !== token.len) at -= 1;
      if (at >= 0) {
        (tokens[stars[at]!] as { role: "open" | "close" | null }).role = "open";
        token.role = "close";
        stars.length = at;
        return;
      }
    }
    if (token.open) stars.push(index);
  });

  const runs: AdTextRun[] = [];
  let bold = 0;
  let italic = 0;
  let link = false;
  const push = (value: string) => {
    if (!value) return;
    const flags = { bold: bold > 0, italic: italic > 0, link };
    const prev = runs[runs.length - 1];
    if (prev && prev.bold === flags.bold && prev.italic === flags.italic && prev.link === flags.link) prev.text += value;
    else runs.push({ text: value, ...flags });
  };
  for (const token of tokens) {
    if (token.kind === "text" || token.role === null) {
      push(token.text);
      continue;
    }
    if (token.kind === "bracket") {
      link = token.role === "open";
      continue;
    }
    const step = token.role === "open" ? 1 : -1;
    if (token.len !== 1) bold += step;
    if (token.len !== 2) italic += step;
  }
  return runs;
}

/** The visible text of some HTML (tags dropped, common entities decoded, spaces collapsed). */
export function htmlText(html: string | null | undefined): string {
  return String(html ?? "")
    .replace(/<(br|\/p|\/li|\/div|\/h[1-6])\b[^>]*>/gi, " ")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

/** A space ad's text as plain words (its editor HTML, or the older plain text). */
export function spaceText(ad: Pick<SpaceAdContent, "html" | "text">): string {
  return ad.html ? htmlText(ad.html) : adPlainText(ad.text);
}

const escapeHtml = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * The older plain text (with its light markup) as editor HTML, so an ad written
 * before the rich-text editor opens in it looking the same. [words] become links
 * to the ad's link (dropped when it has none).
 */
export function adTextToHtml(text: string, link: string | null): string {
  return adTextParagraphs(text)
    .map((runs) => {
      const inner = runs
        .map((run) => {
          let html = escapeHtml(run.text).replace(/\n/g, "<br>");
          if (run.italic) html = `<em>${html}</em>`;
          if (run.bold) html = `<strong>${html}</strong>`;
          if (run.link && link) html = `<a href="${escapeHtml(link)}">${html}</a>`;
          return html;
        })
        .join("");
      return `<p>${inner}</p>`;
    })
    .join("");
}

/** Ad text without its markup, for labels and summaries. */
export function adPlainText(text: string): string {
  return adTextParagraphs(text)
    .map((runs) => runs.map((run) => run.text).join(""))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Does this ad show anything? (An empty one renders nothing.) */
export function hasContent(ad: CustomAd | null | undefined): ad is CustomAd {
  if (!ad) return false;
  if (ad.type === "text") return Boolean(ad.text);
  if (ad.type === "space") return Boolean(ad.headline || ad.text || htmlText(ad.html) || ad.imageId);
  if (ad.type === "ribbon") return Boolean(ad.headline || ad.text || ad.imageId);
  return ad.items.length > 0;
}

/** Every link of an ad, with its label for the stats (headline, or the text ad's text). */
export function customAdLinks(ad: CustomAd | null | undefined): { url: string; label: string }[] {
  if (!ad) return [];
  if (ad.type === "text") return ad.link ? [{ url: ad.link, label: ad.text.slice(0, 200) || "Custom ad" }] : [];
  if (ad.type === "ribbon") return ad.link ? [{ url: ad.link, label: ad.headline || ad.text.slice(0, 120) || "Ribbon ad" }] : [];
  if (ad.type === "space") {
    // The ad's link first (headline, image, button), then any other link written in its text.
    const own = ad.link ? [{ url: ad.link, label: ad.headline || spaceText(ad).slice(0, 120) || "Space ad" }] : [];
    return [...own, ...extractLinks(ad.html).filter((link) => link.url !== ad.link).map((link) => ({ url: link.url, label: link.label || ad.headline || "Space ad" }))];
  }
  return ad.items.filter((item) => item.link).map((item) => ({ url: item.link!, label: item.headline || adPlainText(item.text).slice(0, 120) || "Space ad" }));
}

/** Image ids an ad uses (to check they belong to the Mini-Blog). */
export function customAdImages(ad: CustomAd | null | undefined): string[] {
  if (!ad) return [];
  if (ad.type === "space") return ad.imageId ? [ad.imageId] : [];
  if (ad.type === "ribbon") return [ad.imageId, ad.sourceIconId].filter((id): id is string => Boolean(id));
  if (ad.type === "stack") return ad.items.map((item) => item.imageId).filter((id): id is string => Boolean(id));
  return [];
}

/** A short line for lists: "Space ad · Just 15 trading days left". */
export function customAdSummary(ad: CustomAd): string {
  const title = ad.type === "text" ? ad.text : ad.type === "space" ? ad.headline || spaceText(ad) : ad.type === "ribbon" ? ad.headline || ad.text : ad.header || ad.items[0]?.headline || "";
  const kind = ad.type === "stack" ? `${CUSTOM_AD_TYPE_LABEL.stack} (${ad.items.length})` : CUSTOM_AD_TYPE_LABEL[ad.type];
  return title ? `${kind} · ${title.slice(0, 80)}` : kind;
}

export function emptyCustomAd(type: CustomAdType): CustomAd {
  if (type === "text") return { type: "text", text: "", link: null, sponsor: "", look: "box" };
  if (type === "ribbon") return { type: "ribbon", headline: "", text: "", source: "", sourceIconId: null, imageId: null, link: null, ...DEFAULT_AD_STYLE };
  if (type === "space") return { type: "space", eyebrow: "", buttonWidth: "auto", buttonSize: "normal", headline: "", subhead: "", imageId: null, text: "", html: "", link: null, button: null, layout: "top", ...DEFAULT_AD_STYLE };
  return { type: "stack", header: "Further reading", items: [{ headline: "", imageId: null, text: "", link: null }], ...DEFAULT_AD_STYLE };
}

/** Stored JSON → the clean ad library (unknown shapes dropped, ids unique, capped). */
export function parseAdLibrary(value: unknown): LibraryAd[] {
  if (!Array.isArray(value)) return [];
  const out: LibraryAd[] = [];
  const ids = new Set<string>();
  for (const raw of value) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const id = typeof item.id === "string" && /^[a-z0-9-]{1,40}$/.test(item.id) ? item.id : null;
    const name = line(item.name, 80);
    const ad = parseCustomAd(item.ad);
    if (!id || ids.has(id) || !name || !ad) continue;
    ids.add(id);
    out.push({ id, name, ad });
    if (out.length >= MAX_LIBRARY_ADS) break;
  }
  return out;
}

/** A new library id from a name, unique among the existing ones. */
export function newLibraryId(name: string, existing: readonly { id: string }[]): string {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 30) || "ad";
  let id = base;
  for (let n = 2; existing.some((item) => item.id === id); n += 1) id = `${base}-${n}`;
  return id;
}

export function parseBottomPosition(value: unknown): BottomPosition {
  return value === "before" ? "before" : "after";
}

export type LibraryAdStats = { posts: number; uniqueViews: number; clicks: number; unique: number; ctr: number | null };

/**
 * How one library ad performs: the posts that show it (in any slot), their
 * unique views, and the clicks on the ad's own links on those posts. Unique
 * clickers are summed per link, so a reader who clicked two links of a stack
 * counts twice (an upper bound, the same as a post's link table).
 */
export function libraryAdStats(
  item: LibraryAd,
  posts: readonly { id: string; topAd: string; contentAd: string; bottomAd: string }[],
  stats: ReadonlyMap<string, { uniqueViews: number; links: readonly { url: string; kind: string; clicks: number; unique: number }[] }>,
): LibraryAdStats {
  const value = `lib:${item.id}`;
  const urls = new Set(customAdLinks(item.ad).map((link) => link.url));
  const out: LibraryAdStats = { posts: 0, uniqueViews: 0, clicks: 0, unique: 0, ctr: null };
  for (const post of posts) {
    if (post.topAd !== value && post.contentAd !== value && post.bottomAd !== value) continue;
    out.posts += 1;
    const stat = stats.get(post.id);
    if (!stat) continue;
    out.uniqueViews += stat.uniqueViews;
    for (const link of stat.links) {
      if (link.kind !== "ad" || !urls.has(link.url)) continue;
      out.clicks += link.clicks;
      out.unique += link.unique;
    }
  }
  out.ctr = out.uniqueViews > 0 ? Math.min(1, out.unique / out.uniqueViews) : null;
  return out;
}
