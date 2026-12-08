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

export const AD_SLOTS = ["top", "content", "bottom"] as const;
export type AdSlot = (typeof AD_SLOTS)[number];

export const SLOT_LABEL: Record<AdSlot, string> = { top: "Top ad", content: "Content ad", bottom: "Bottom ad" };

export const CUSTOM_AD_TYPES = ["text", "space", "stack"] as const;
export type CustomAdType = (typeof CUSTOM_AD_TYPES)[number];
export const CUSTOM_AD_TYPE_LABEL: Record<CustomAdType, string> = { text: "Text ad", space: "Space ad", stack: "Space ad stack" };

export const BOTTOM_POSITIONS = ["before", "after"] as const;
export type BottomPosition = (typeof BOTTOM_POSITIONS)[number];

export const MAX_STACK_ITEMS = 4;
export const MAX_LIBRARY_ADS = 100;

export type SpaceItem = { headline: string; imageId: string | null; text: string; link: string | null };
export type TextAdContent = { type: "text"; text: string; link: string | null };
/** top: headline, then the image, then the text and link/button. side: the image on the right of the text (like a stack item). */
export const SPACE_LAYOUTS = ["top", "side"] as const;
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
export type AdBox = { bg: string | null; border: string | null; linkColor: string | null; align: AdAlign; headlineSize: number | null; textSize: number | null };
export const DEFAULT_AD_STYLE: AdBox = { bg: null, border: null, linkColor: null, align: "left", headlineSize: null, textSize: null };

/** The style part of a space ad or stack (to carry it over when the type changes). */
export function adStyle(ad: AdBox): AdBox {
  return { bg: ad.bg, border: ad.border, linkColor: ad.linkColor, align: ad.align, headlineSize: ad.headlineSize, textSize: ad.textSize };
}

function size(value: unknown, min: number, max: number): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : null;
}
/** button: null = a "Details here" link after the text; text = a button under it. */
export type SpaceAdContent = { type: "space"; headline: string; imageId: string | null; text: string; link: string | null; button: string | null; layout: SpaceLayout } & AdBox;
export type StackAdContent = { type: "stack"; header: string; items: SpaceItem[] } & AdBox;
export type CustomAd = TextAdContent | SpaceAdContent | StackAdContent;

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
    linkColor: cleanColor(ad.linkColor),
    align: (AD_ALIGNS as readonly unknown[]).includes(ad.align) ? (ad.align as AdAlign) : "left",
    headlineSize: size(ad.headlineSize, 12, 48),
    textSize: size(ad.textSize, 11, 28),
  };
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
  if (ad.type === "text") return { type: "text", text: block(ad.text, 400), link: cleanLink(ad.link) };
  if (ad.type === "space") {
    const item = spaceItem(ad);
    return { type: "space", headline: item?.headline ?? "", imageId: item?.imageId ?? null, text: item?.text ?? "", link: item?.link ?? null, button: line(ad.button, 60) || null, layout: ad.layout === "side" ? "side" : "top", ...box(ad) };
  }
  if (ad.type === "stack") {
    const items = (Array.isArray(ad.items) ? ad.items : []).map(spaceItem).filter((item): item is SpaceItem => Boolean(item)).slice(0, MAX_STACK_ITEMS);
    return { type: "stack", header: line(ad.header, 80), items, ...box(ad) };
  }
  return null;
}

/** Does this ad show anything? (An empty one renders nothing.) */
export function hasContent(ad: CustomAd | null | undefined): ad is CustomAd {
  if (!ad) return false;
  if (ad.type === "text") return Boolean(ad.text);
  if (ad.type === "space") return Boolean(ad.headline || ad.text || ad.imageId);
  return ad.items.length > 0;
}

/** Every link of an ad, with its label for the stats (headline, or the text ad's text). */
export function customAdLinks(ad: CustomAd | null | undefined): { url: string; label: string }[] {
  if (!ad) return [];
  if (ad.type === "text") return ad.link ? [{ url: ad.link, label: ad.text.slice(0, 200) || "Custom ad" }] : [];
  if (ad.type === "space") return ad.link ? [{ url: ad.link, label: ad.headline || ad.text.slice(0, 120) || "Space ad" }] : [];
  return ad.items.filter((item) => item.link).map((item) => ({ url: item.link!, label: item.headline || item.text.slice(0, 120) || "Space ad" }));
}

/** Image ids an ad uses (to check they belong to the Mini-Blog). */
export function customAdImages(ad: CustomAd | null | undefined): string[] {
  if (!ad) return [];
  if (ad.type === "space") return ad.imageId ? [ad.imageId] : [];
  if (ad.type === "stack") return ad.items.map((item) => item.imageId).filter((id): id is string => Boolean(id));
  return [];
}

/** A short line for lists: "Space ad · Just 15 trading days left". */
export function customAdSummary(ad: CustomAd): string {
  const title = ad.type === "text" ? ad.text : ad.type === "space" ? ad.headline || ad.text : ad.header || ad.items[0]?.headline || "";
  const kind = ad.type === "stack" ? `${CUSTOM_AD_TYPE_LABEL.stack} (${ad.items.length})` : CUSTOM_AD_TYPE_LABEL[ad.type];
  return title ? `${kind} · ${title.slice(0, 80)}` : kind;
}

export function emptyCustomAd(type: CustomAdType): CustomAd {
  if (type === "text") return { type: "text", text: "", link: null };
  if (type === "space") return { type: "space", headline: "", imageId: null, text: "", link: null, button: null, layout: "top", ...DEFAULT_AD_STYLE };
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
