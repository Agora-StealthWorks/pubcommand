/**
 * Reading what the pipeline needs out of an article's HTML: chart and infographic candidates, the publish date,
 * and the newest article links on a source's page (for source revisits). No network here.
 */
import { decodeEntities } from "../research/ingest";
import type { ImageCandidate } from "./prompts";

const SKIP_IMAGE = /(logo|icon|avatar|headshot|author|sprite|badge|pixel|tracking|spacer|emoji|gravatar|favicon|banner-ad|advert|\/ads?\/|social|share|button)/i;
const attr = (tag: string, name: string) => {
  const m = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
  return m ? decodeEntities(m[2] ?? m[3] ?? m[4] ?? "").trim() : "";
};
const textOf = (html: string) => decodeEntities(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();

/** Pick the biggest candidate from a srcset. */
function fromSrcset(srcset: string): string {
  const parts = srcset.split(",").map((part) => part.trim().split(/\s+/));
  let best = "";
  let width = -1;
  for (const [url, size] of parts) {
    const w = size ? parseInt(size, 10) || 0 : 0;
    if (url && w >= width) {
      best = url;
      width = w;
    }
  }
  return best;
}

/**
 * Images in the article body that could be charts or infographics: absolute http(s) URLs, not logos, icons,
 * tracking pixels or tiny images, with alt text and figure captions. At most `max`, in page order.
 */
export function imageCandidates(html: string, baseUrl: string, max = 12): ImageCandidate[] {
  const out: ImageCandidate[] = [];
  const body = html.replace(/<(script|style|noscript|svg|header|footer|nav)[\s\S]*?<\/\1>/gi, " ");
  const figures = [...body.matchAll(/<figure[\s\S]*?<\/figure>/gi)].map((m) => ({ start: m.index ?? 0, end: (m.index ?? 0) + m[0].length, caption: textOf(/<figcaption[\s\S]*?<\/figcaption>/i.exec(m[0])?.[0] ?? "") }));
  for (const match of body.matchAll(/<img\b[^>]*>/gi)) {
    const tag = match[0];
    const raw = attr(tag, "data-src") || attr(tag, "data-lazy-src") || attr(tag, "src") || fromSrcset(attr(tag, "srcset") || attr(tag, "data-srcset"));
    if (!raw || raw.startsWith("data:")) continue;
    let src: string;
    try {
      src = new URL(raw, baseUrl).toString();
    } catch {
      continue;
    }
    if (!/^https?:/i.test(src) || /\.(svg|gif|ico)(\?|$)/i.test(src)) continue;
    const alt = attr(tag, "alt").slice(0, 300);
    const width = parseInt(attr(tag, "width"), 10);
    const height = parseInt(attr(tag, "height"), 10);
    if ((width && width < 200) || (height && height < 120)) continue;
    if (SKIP_IMAGE.test(src) || SKIP_IMAGE.test(attr(tag, "class"))) continue;
    if (out.some((img) => img.src === src)) continue;
    const index = match.index ?? 0;
    const caption = figures.find((f) => index >= f.start && index <= f.end)?.caption.slice(0, 300) ?? "";
    out.push({ src, alt, caption });
    if (out.length >= max) break;
  }
  return out;
}

/** The article's publish date from common meta tags or JSON-LD, as YYYY-MM-DD. */
export function publishedDate(html: string): string | null {
  const head = html.slice(0, 200_000);
  const patterns = [
    /<meta[^>]+(?:property|name|itemprop)=["'](?:article:published_time|og:published_time|datePublished|date|pubdate|parsely-pub-date|sailthru\.date)["'][^>]*content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name|itemprop)=["'](?:article:published_time|datePublished)["']/i,
    /"datePublished"\s*:\s*"([^"]+)"/i,
    /<time[^>]+datetime=["']([^"']+)["']/i,
  ];
  for (const pattern of patterns) {
    const value = pattern.exec(head)?.[1];
    if (!value) continue;
    const date = new Date(value);
    if (!Number.isNaN(date.getTime()) && date.getUTCFullYear() > 1990) return date.toISOString().slice(0, 10);
  }
  return null;
}

/**
 * Links on a source's home or section page that look like articles on the same site: a path with a dated or
 * long, hyphenated slug. Used to revisit tracked sources. At most `max`, in page order.
 */
export function articleLinks(html: string, pageUrl: string, max = 15): string[] {
  let base: URL;
  try {
    base = new URL(pageUrl);
  } catch {
    return [];
  }
  const host = base.hostname.replace(/^www\./, "");
  const out: string[] = [];
  for (const match of html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"'#]+)["']/gi)) {
    let url: URL;
    try {
      url = new URL(decodeEntities(match[1]!), base);
    } catch {
      continue;
    }
    if (url.hostname.replace(/^www\./, "") !== host) continue;
    const path = url.pathname;
    const slug = path.split("/").filter(Boolean).pop() ?? "";
    const looksLikeArticle = /\/20\d{2}\/\d{1,2}\//.test(path) || (slug.split("-").length >= 4 && slug.length >= 20) || /\/(article|story|news|research|insights?)\/[^/]{12,}/.test(path);
    if (!looksLikeArticle || /\/(tag|category|author|topic|page|search)\//.test(path)) continue;
    url.hash = "";
    url.search = "";
    const text = url.toString();
    if (!out.includes(text)) out.push(text);
    if (out.length >= max) break;
  }
  return out;
}
