import { MAX_AD_HTML, parseAdLibrary, parseCustomAd, type CustomAd, type LibraryAd } from "../../../../../modules/miniblog/custom-ads";
import sanitizeHtml from "sanitize-html";
import { RICH_TEXT_SANITIZE } from "@/components/rich-text-editor/sanitize";

/** The rich-text rules, narrowed to what the ad editor offers: no images, embeds, headings, quotes or dividers. */
const AD_SANITIZE: sanitizeHtml.IOptions = {
  ...RICH_TEXT_SANITIZE,
  allowedTags: ["p", "br", "strong", "b", "em", "i", "u", "s", "a", "ul", "ol", "li", "span", "mark"],
  allowedClasses: {},
};

function sanitizeAdHtml(html: string): string {
  const clean = sanitizeHtml(html.slice(0, MAX_AD_HTML * 2), AD_SANITIZE).trim();
  // Too long: cut, then clean again so the cut never leaves a broken tag.
  return clean.length > MAX_AD_HTML ? sanitizeHtml(clean.slice(0, MAX_AD_HTML), AD_SANITIZE).trim() : clean;
}

/**
 * The rich text of space ads (`html`, written in the rich-text editor) is cleaned with the
 * shared rich-text sanitizer on save and again before it is rendered or handed to the
 * editor, so a stored or hand-made value can never carry script. Server only (the
 * sanitizer is not shipped to the browser): pages pass already-cleaned ads to client parts.
 */
export function cleanCustomAd<T extends CustomAd | null>(ad: T): T {
  if (!ad || ad.type !== "space" || !ad.html) return ad;
  return { ...ad, html: sanitizeAdHtml(ad.html) };
}

/** Stored ad JSON → the same JSON with its rich text cleaned (anything that is not an ad stays as is). */
export function cleanCustomAdJson(raw: unknown): unknown {
  const ad = parseCustomAd(raw);
  return ad ? cleanCustomAd(ad) : raw;
}

/** The ad library with every ad's rich text cleaned. */
export function cleanAdLibrary(value: unknown): LibraryAd[] {
  return parseAdLibrary(value).map((item) => ({ ...item, ad: cleanCustomAd(item.ad) }));
}
