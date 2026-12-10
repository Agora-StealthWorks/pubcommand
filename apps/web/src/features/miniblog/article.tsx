import type { CSSProperties, ReactNode } from "react";
import { AdCodeRunner } from "./tracker";
import { adTextParagraphs, type ButtonWidth, type CustomAd, type RibbonAdContent, type SpaceItem, type SpaceLayout, type TextAdLook } from "../../../../../modules/miniblog/custom-ads";
import { contrastText, safeColor } from "../../../../../modules/miniblog/site";
import { rewriteLinks } from "../../../../../modules/miniblog/links";
import { FONT_STACKS, themeById, type MiniBlogTheme } from "../../../../../modules/miniblog/themes";

/**
 * The Mini-Blog page parts, shared by the public pages (server) and the admin
 * live previews (client). Presentation only: callers pass HTML that is already
 * sanitized. The look comes from CSS variables set by <LookStyle>, so a theme or
 * color change in the editor shows instantly.
 */

export type Look = {
  theme: MiniBlogTheme;
  headerBg: string;
  headerText: string;
  /** Links, the T-Letter footer's "View Archives". */
  accentColor: string;
  /** The Mini-Blog's own border color (content box outline, "Action to take" box); null = the theme's lines and the link color for the boxed action box. */
  ownBorder: string | null;
  /** The "Action to take" box border in the boxed style: the own border color, else the link color. */
  borderColor: string;
  accentText: string;
  /** Buttons (action button, subscribe buttons). */
  buttonColor: string;
  buttonText: string;
  /** The page around the content box, and readable small text on it. */
  pageBg: string;
  pageMuted: string;
  /** Links that sit on the page itself ("View Archives", the folded archive): the link color when it reads on the page. */
  pageLink: string;
  titleColor: string;
  logoHeight: number;
};

/** WCAG contrast ratio of two #rrggbb colors. */
function contrastRatio(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
  };
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x! + 0.05) / (y! + 0.05);
}

export type LookSettings = { theme: string; headerBg: string; accentColor: string; logoHeight: number; pageBg?: string | null; buttonColor?: string | null; borderColor?: string | null };

/**
 * The look of a Mini-Blog: its theme, with its own header, link, button and page
 * colors and logo size on top. An empty page color keeps the theme's; an empty
 * button color uses the link color; an empty border color keeps the theme's
 * outlines (and the link color on the boxed "Action to take" box).
 */
export function lookFrom(site: LookSettings): Look {
  const theme = themeById(site.theme);
  const headerBg = safeColor(site.headerBg, theme.headerBg);
  const accentColor = safeColor(site.accentColor, theme.accent);
  const buttonColor = safeColor(site.buttonColor, accentColor);
  const ownBorder = site.borderColor ? safeColor(site.borderColor, "") || null : null;
  const pageBg = safeColor(site.pageBg, theme.pageBg);
  // Footer and legal text sit on the page: keep them readable on whatever color it is.
  const pageMuted = pageBg.toLowerCase() === theme.pageBg.toLowerCase() ? theme.muted : contrastText(pageBg) === "#ffffff" ? "rgba(255,255,255,0.78)" : "rgba(17,24,39,0.7)";
  const headerText = contrastText(headerBg);
  // The T-Letter title takes the header color, unless that color is too light to read on a card.
  const titleColor = theme.title === "header" ? (headerText === "#ffffff" ? headerBg : theme.ink) : theme.title;
  const pageLink = contrastRatio(accentColor, pageBg) >= 3 ? accentColor : contrastText(pageBg) === "#ffffff" ? "#ffffff" : "#111827";
  return { theme, headerBg, headerText, accentColor, ownBorder, borderColor: ownBorder ?? accentColor, accentText: contrastText(accentColor), buttonColor, buttonText: contrastText(buttonColor), pageBg, pageMuted, pageLink, titleColor, logoHeight: Math.max(16, Math.min(120, Math.round(site.logoHeight))) };
}

/** Typography for sanitized rich text (the T-Letter body rules). */
const CSS = `
.mb-root{background:var(--mb-page);color:var(--mb-ink);font-family:var(--mb-font);min-height:100%;display:flex;flex-direction:column}
.mb-header{background:var(--mb-header);color:var(--mb-header-ink);padding:14px 18px;display:flex;justify-content:center;align-items:center}
.mb-header a{display:inline-flex;align-items:center;max-width:100%;color:inherit;text-decoration:none}
.mb-header img{max-width:100%;width:auto;display:block;flex:none;object-fit:contain}
.mb-header .mb-name{font-weight:700;font-size:18px;letter-spacing:-.01em;overflow-wrap:anywhere;text-align:center}
.mb-header.mb-light{border-bottom:1px solid var(--mb-line)}
.mb-wrap{width:100%;max-width:680px;margin:0 auto;padding:18px 16px 40px;flex:1}
.mb-stack>*+*{margin-top:18px}
.mb-textad{display:block;background:var(--mb-ad);border:1px solid var(--mb-line);border-radius:10px;padding:12px 14px;font-size:13px;line-height:1.45;text-align:center;color:var(--mb-muted);white-space:pre-line;overflow-wrap:anywhere}
a.mb-textad{color:var(--mb-accent);text-decoration:underline}
.mb-textad-plain{margin:0;font-size:16px;line-height:1.5;text-align:left;color:var(--mb-ink);overflow-wrap:anywhere}
.mb-textad-plain .mb-textad-link{font-weight:700;color:var(--mb-accent);text-decoration:underline}
.mb-textad-sponsor{display:inline-block;font-weight:400;text-decoration:none;color:var(--mb-ink)}
.mb-textad .mb-textad-sponsor{color:var(--mb-muted)}
.mb-textad-plain .mb-textad-sponsor{display:inline}
.mb-ribbon{display:flex;align-items:center;gap:16px;background:#fff;border:1px solid #d9dde3;border-radius:14px;padding:14px 14px 14px 18px;color:var(--mb-ink);text-decoration:none;box-shadow:0 1px 2px rgba(16,24,40,.05)}
a.mb-ribbon:hover{border-color:#b8bec7}
.mb-ribbon-body{flex:1;min-width:0}
.mb-ribbon-h{display:block;font-weight:700;font-size:var(--mb-ad-h,17px);line-height:1.3;color:var(--mb-ribbon-h,var(--mb-ink));margin:0 0 4px;overflow-wrap:anywhere}
.mb-ribbon-t{display:block;font-size:var(--mb-ad-t,14px);line-height:1.45;color:var(--mb-ink);opacity:.85;margin:0 0 8px;overflow-wrap:anywhere}
.mb-ribbon-src{display:flex;align-items:center;gap:6px;font-size:13px;line-height:1.3;color:var(--mb-muted)}
.mb-ribbon-icon{width:16px;height:16px;object-fit:contain;border-radius:2px;flex:none}
.mb-ribbon-img{flex:none;width:104px;height:104px;object-fit:cover;border-radius:10px;display:block}
@media (max-width:480px){.mb-ribbon{gap:12px;padding:12px}.mb-ribbon-img{width:80px;height:80px}}
@container (max-width:480px){.mb-ribbon{gap:12px;padding:12px}.mb-ribbon-img{width:80px;height:80px}}
.mb-adcode{text-align:center;overflow:hidden}
.mb-adph{border:1px dashed var(--mb-muted);border-radius:10px;padding:14px;text-align:center;font-size:12px;color:var(--mb-muted)}
.mb-card{background:var(--mb-card);border:1px solid var(--mb-card-line);border-radius:var(--mb-radius);padding:24px 20px 20px}
.mb-date{color:var(--mb-muted);font-size:13px;margin:0 0 6px}
.mb-title{color:var(--mb-title);font-size:24px;line-height:1.25;font-weight:700;margin:0 0 16px;overflow-wrap:anywhere}
.mb-body{color:var(--mb-ink);font-size:16.5px;line-height:1.6;overflow-wrap:anywhere}
.mb-body p{margin:0 0 1em}.mb-body>*:last-child{margin-bottom:0}
.mb-body a{color:var(--mb-accent);text-decoration:underline}
.mb-body h2{font-size:1.3rem;font-weight:700;margin:1.1em 0 .5em}.mb-body h3{font-size:1.12rem;font-weight:700;margin:1em 0 .45em}
.mb-body ul{list-style:disc;padding-left:1.3rem;margin:0 0 1em}.mb-body ol{list-style:decimal;padding-left:1.3rem;margin:0 0 1em}.mb-body li{margin:.25em 0}
.mb-body blockquote{border-left:4px solid var(--mb-line);padding-left:12px;margin:0 0 1em;color:var(--mb-muted)}
.mb-body img{border-radius:8px;height:auto;max-width:100%}
.mb-body table{border-collapse:collapse;width:100%;font-size:15px}.mb-body th,.mb-body td{border:1px solid var(--mb-line);padding:8px 10px;text-align:left}
.mb-inline-ad{margin:1.2em 0}
.mb-bottom-ad{margin-top:22px}
.mb-space{display:flex;gap:16px;align-items:flex-start;text-align:left}
.mb-space-body{flex:1;min-width:0}
.mb-space-h{display:block;color:var(--mb-accent);text-decoration:underline;text-align:var(--mb-ad-align,left);font-size:var(--mb-ad-h,19px);line-height:1.3;font-weight:700;margin:0 0 8px;overflow-wrap:anywhere}
.mb-space-t{color:var(--mb-ink);font-size:var(--mb-ad-t,15px);line-height:1.6;margin:0;white-space:pre-line;overflow-wrap:anywhere}
.mb-space-t a{color:var(--mb-accent);text-decoration:underline}
.mb-space-img{flex:none;width:34%;max-width:200px}
.mb-space-img img{display:block;width:100%;height:auto;border-radius:4px}
.mb-space .mb-btn{margin:12px 0 0}
.mb-space-eyebrow{color:var(--mb-muted);text-align:var(--mb-ad-align,left);font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;line-height:1.3;margin:0 0 4px}
.mb-space-sub{color:var(--mb-muted);font-style:italic;text-align:var(--mb-ad-align,left);font-size:calc(var(--mb-ad-t,15px) + 2px);line-height:1.4;margin:-2px 0 12px;overflow-wrap:anywhere}
.mb-space-t+.mb-space-t{margin-top:10px}
.mb-space-rich{color:var(--mb-ink);font-size:var(--mb-ad-t,15px);line-height:1.6;overflow-wrap:anywhere}
.mb-space-rich>*{margin:0}.mb-space-rich>*+*{margin-top:10px}.mb-space-rich+.mb-space-t{margin-top:10px}
.mb-space-rich a{color:var(--mb-accent);text-decoration:underline}
.mb-space-rich ul,.mb-space-rich ol{padding-left:1.4em;display:flow-root}.mb-space-rich ul{list-style:disc}.mb-space-rich ol{list-style:decimal}
.mb-space-cta{text-align:var(--mb-ad-align,left)}.mb-space-cta .mb-btn{display:inline-block;margin:14px 0 0}
.mb-space-cta-wide .mb-btn{width:66%;min-width:min(100%,260px);box-sizing:border-box}.mb-space-cta-full .mb-btn{width:100%;box-sizing:border-box}
.mb-space-cta-large .mb-btn{font-size:20px;padding:15px 30px;border-radius:10px}
@media (max-width:480px){.mb-space-cta-wide .mb-btn{width:100%}}
@container (max-width:480px){.mb-space-cta-wide .mb-btn{width:100%}}
.mb-space-cta .mb-space-btn{background:var(--mb-ad-button,var(--mb-button));color:var(--mb-ad-button-ink,var(--mb-button-ink))}
.mb-space-wrap{display:block}.mb-space-wrap::after{content:"";display:table;clear:both}
.mb-space-wrap .mb-space-img{float:left;width:38%;max-width:220px;margin:4px 16px 8px 0}
.mb-space-wrap .mb-space-cta{clear:both}
.mb-spacead{background:var(--mb-card);border:1px solid var(--mb-card-line);border-radius:var(--mb-radius);padding:18px 20px}
.mb-stack-h{color:var(--mb-accent);text-align:var(--mb-ad-align,left);font-size:calc(var(--mb-ad-h,19px) + 1px);font-weight:700;margin:0 0 6px}
.mb-stack-item{padding:16px 0;border-bottom:1px solid var(--mb-line)}.mb-stack-item:last-child{border-bottom:0;padding-bottom:0}
.mb-card .mb-spacead{border:0;padding:0;background:transparent}
.mb-card .mb-stack{border-top:1px solid var(--mb-line);padding-top:14px}
.mb-space-top{display:block}.mb-space-top .mb-space-img{width:100%;max-width:none;margin:0 0 12px}
@media (max-width:480px){.mb-space{flex-direction:column-reverse}.mb-space-img{width:100%;max-width:none}.mb-space-wrap .mb-space-img{float:none;width:100%;max-width:none;margin:0 0 12px}}
@container (max-width:480px){.mb-space{flex-direction:column-reverse}.mb-space-img{width:100%;max-width:none}.mb-space-wrap .mb-space-img{float:none;width:100%;max-width:none;margin:0 0 12px}}
.mb-action{margin-top:24px;border-radius:8px;padding:20px}
.mb-action.tletter{background:var(--mb-ad);border:var(--mb-action-border)}
.mb-action.boxed{border:2px solid var(--mb-border)}
.mb-action-line{font-size:21px;line-height:1.45;margin:0;overflow-wrap:anywhere}
.mb-action.tletter .mb-action-text{color:var(--mb-action);font-weight:700;white-space:pre-line}
.mb-action.boxed .mb-action-label{display:block;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:var(--mb-border)}
.mb-action.boxed .mb-action-line{font-size:17px;font-weight:600}
.mb-action.boxed .mb-action-text{white-space:pre-line}
.mb-action-secondary{color:var(--mb-muted);font-size:12.5px;font-style:italic;line-height:1.5;margin:10px 0 0}
.mb-btn{display:block;width:fit-content;max-width:100%;background:var(--mb-button);color:var(--mb-button-ink);text-decoration:none;font-weight:700;font-size:15px;padding:12px 22px;border-radius:8px;margin:16px auto 0;text-align:center;overflow-wrap:anywhere}
.mb-sub{background:var(--mb-card);border:1px solid var(--mb-card-line);border-radius:var(--mb-radius);padding:20px;text-align:center}
.mb-sub p{margin:0}.mb-sub .mb-sub-title{font-weight:700;font-size:16px}.mb-sub .mb-sub-tag{color:var(--mb-muted);font-size:14px;margin-top:4px}
.mb-sub a{display:inline-flex;min-height:44px;align-items:center;justify-content:center;border-radius:8px;padding:0 20px;margin-top:14px;font-weight:700;font-size:14px;background:var(--mb-button);color:var(--mb-button-ink);text-decoration:none}
.mb-foot{display:grid;grid-template-columns:1fr 1fr 1fr;align-items:start;column-gap:10px;border-top:1px solid var(--mb-line);padding-top:14px;font-size:11px;line-height:1.35;color:var(--mb-page-muted)}
.mb-foot>span:nth-child(1){text-align:left;overflow-wrap:anywhere}.mb-foot>span:nth-child(2){text-align:center;overflow-wrap:anywhere}.mb-foot>span:nth-child(3){text-align:right;color:var(--mb-page-link);font-weight:700;overflow-wrap:anywhere}
.mb-arch summary{cursor:pointer;list-style:none}.mb-arch summary::-webkit-details-marker{display:none}
.mb-arch ul{list-style:none;padding:0;margin:12px 0 0}.mb-arch li{border-bottom:1px solid var(--mb-line)}
.mb-arch li a{display:block;padding:8px 0;color:var(--mb-page-link);text-decoration:none;font-size:15px;overflow-wrap:anywhere}
.mb-arch-date{display:block;color:var(--mb-page-muted);font-size:12px}.mb-archive .mb-arch-date{color:var(--mb-muted)}
.mb-archive{background:var(--mb-card);border:1px solid var(--mb-card-line);border-radius:var(--mb-radius)}
.mb-archive h2{margin:0;border-bottom:1px solid var(--mb-line);padding:12px 20px;font-size:13px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--mb-muted)}
.mb-archive ul{list-style:none;margin:0;padding:0}.mb-archive li{border-bottom:1px solid var(--mb-line)}.mb-archive li:last-child{border-bottom:0}
.mb-archive a{display:block;padding:12px 20px;color:inherit;text-decoration:none}
.mb-archive .mb-ex{display:block;color:var(--mb-muted);font-size:14px}
.mb-legal{margin-top:14px;font-size:11px;line-height:1.5;color:var(--mb-page-muted);text-align:center}
.mb-legal p{margin:2px 0}.mb-legal a{color:inherit;text-decoration:underline}.mb-legal a+a{margin-left:12px}
.mb-classic-foot{border-top:1px solid var(--mb-line);background:var(--mb-card);padding:22px 16px;text-align:center;font-size:12px;color:var(--mb-muted)}
.mb-classic-foot p{margin:3px 0}.mb-classic-foot a{color:inherit;text-decoration:underline;margin:0 6px}
`;

/** CSS variables for one look, set on the page root. */
export function lookVars(look: Look): CSSProperties {
  const t = look.theme;
  return {
    "--mb-page": look.pageBg,
    "--mb-page-muted": look.pageMuted,
    "--mb-page-link": look.pageLink,
    "--mb-card": t.cardBg,
    "--mb-card-line": look.ownBorder ?? t.cardBorder,
    "--mb-border": look.borderColor,
    "--mb-action-border": look.ownBorder ? `1px solid ${look.ownBorder}` : "0",
    "--mb-line": t.line,
    "--mb-ink": t.ink,
    "--mb-muted": t.muted,
    "--mb-title": look.titleColor,
    "--mb-font": FONT_STACKS[t.font],
    "--mb-radius": `${t.radius}px`,
    "--mb-ad": t.adBg,
    "--mb-action": t.actionInk,
    "--mb-header": look.headerBg,
    "--mb-header-ink": look.headerText,
    "--mb-accent": look.accentColor,
    "--mb-accent-ink": look.accentText,
    "--mb-button": look.buttonColor,
    "--mb-button-ink": look.buttonText,
  } as CSSProperties;
}

export function LookStyle() {
  return <style dangerouslySetInnerHTML={{ __html: CSS }} />;
}

/** The page frame: CSS variables on the root, then children. */
export function LookRoot({ look, children, className = "" }: { look: Look; children: ReactNode; className?: string }) {
  return (
    <div className={`mb-root ${className}`} style={lookVars(look)}>
      <LookStyle />
      {children}
    </div>
  );
}

/** Header bar with the logo centered (the brand name only when there is no logo). */
export function BlogHeader({ look, logoSrc, name, href }: { look: Look; logoSrc: string | null; name: string; href: string | null }) {
  const inner = logoSrc ? (
    // An explicit height (not max-height): an SVG logo with only a viewBox has no
    // intrinsic size and would collapse to 0×0 inside the shrink-to-fit link.
    <img src={logoSrc} alt={name} style={{ height: look.logoHeight }} />
  ) : (
    <span className="mb-name">{name}</span>
  );
  // A header in the page color (Minimal) gets a hairline so it still reads as a header.
  const flush = look.headerBg.toLowerCase() === look.pageBg.toLowerCase();
  return (
    <header className={`mb-header ${flush ? "mb-light" : ""}`}>
      {href ? (
        <a href={href} aria-label={name}>
          {inner}
        </a>
      ) : (
        inner
      )}
    </header>
  );
}

export function TextAd({ text, href, sponsor, look = "box" }: { text: string; href: string | null; sponsor?: string; look?: TextAdLook }) {
  // The space sits outside the span: in the grey box the span is inline-block (so the link's underline skips it), which would drop a leading space.
  const credit = sponsor ? (
    <>
      {" "}
      <span className="mb-textad-sponsor">{`[Sponsored by ${sponsor}]`}</span>
    </>
  ) : null;
  if (look === "plain") {
    // A bold link on its own line, then "[Sponsored by …]" in plain text: no box.
    return (
      <p className="mb-textad-plain" data-ad="text">
        {href ? (
          <a className="mb-textad-link" href={href} rel="nofollow sponsored noopener">
            {text}
          </a>
        ) : (
          <strong>{text}</strong>
        )}
        {credit}
      </p>
    );
  }
  return href ? (
    <a className="mb-textad" href={href} rel="nofollow sponsored noopener">
      {text}
      {credit}
    </a>
  ) : (
    <div className="mb-textad">
      {text}
      {credit}
    </div>
  );
}

/** The ribbon space ad: a news-card link (headline, a line of text, a source line, an image on the right). */
function RibbonAd({ ad, links }: { ad: RibbonAdContent; links: AdLinks }) {
  const href = ad.link ? links.href(ad.link) : null;
  // Colors are validated #rrggbb and sizes clamped numbers (custom-ads.ts).
  const style: Record<string, string> = {};
  if (ad.bg) style.background = ad.bg;
  if (ad.border) style.border = `${ad.borderWidth ?? 2}px solid ${ad.border}`;
  if (ad.linkColor) style["--mb-ribbon-h"] = ad.linkColor;
  if (ad.headlineSize) style["--mb-ad-h"] = `${ad.headlineSize}px`;
  if (ad.textSize) style["--mb-ad-t"] = `${ad.textSize}px`;
  const inner = (
    <>
      <span className="mb-ribbon-body">
        {ad.headline ? <span className="mb-ribbon-h">{ad.headline}</span> : null}
        {ad.text ? <span className="mb-ribbon-t">{ad.text}</span> : null}
        {ad.source || ad.sourceIconId ? (
          <span className="mb-ribbon-src">
            {ad.sourceIconId ? <img className="mb-ribbon-icon" src={links.imageSrc(ad.sourceIconId)} alt="" loading="lazy" /> : null}
            {ad.source}
          </span>
        ) : null}
      </span>
      {ad.imageId ? <img className="mb-ribbon-img" src={links.imageSrc(ad.imageId)} alt="" loading="lazy" /> : null}
    </>
  );
  return href ? (
    <a className="mb-ribbon" data-ad="ribbon" href={href} rel="nofollow sponsored noopener" style={style as CSSProperties}>
      {inner}
    </a>
  ) : (
    <div className="mb-ribbon" data-ad="ribbon" style={style as CSSProperties}>
      {inner}
    </div>
  );
}

/** An ad network snippet, live on public pages (its scripts run: see AdCodeRunner). */
export function AdCodeSlot({ html, label }: { html: string; label: string }) {
  return <AdCodeRunner html={html} zone={label} />;
}

/** What the admin preview shows instead of running an ad network's script. */
export function AdPlaceholder({ label }: { label: string }) {
  return <div className="mb-adph">Ad: {label}</div>;
}

/** Where a custom ad's link and image point (tracked /go/ links on public pages, "#" in previews). */
export type AdLinks = { href: (url: string) => string | null; imageSrc: (imageId: string) => string };

/** Ad text with its light markup (custom-ads.ts → adTextParagraphs): paragraphs, **bold**, *italic*, [words] = the ad's link. */
function AdText({ text, href, rel, details }: { text: string; href: string | null; rel: string; details: ReactNode }) {
  const paragraphs = adTextParagraphs(text);
  return (
    <>
      {paragraphs.map((runs, index) => (
        <p key={index} className="mb-space-t">
          {runs.map((run, i) => {
            let node: ReactNode = run.text;
            if (run.italic) node = <em>{node}</em>;
            if (run.bold) node = <strong>{node}</strong>;
            if (run.link && href)
              node = (
                <a href={href} rel={rel}>
                  {node}
                </a>
              );
            return <span key={i}>{node}</span>;
          })}
          {details && index === paragraphs.length - 1 ? <> {details}.</> : null}
        </p>
      ))}
    </>
  );
}

/** Ad HTML from the rich-text editor, already sanitized (features/miniblog/ad-html.ts), with tracked links and sponsored rel. */
function AdRichText({ html, links, details }: { html: string; links: AdLinks; details: ReactNode }) {
  const tracked = rewriteLinks(html, (url) => links.href(url)).replace(/<a\b([^>]*?)\s+rel="[^"]*"/gi, "<a$1").replace(/<a\b/gi, '<a rel="nofollow sponsored noopener"');
  return (
    <>
      <div className="mb-space-rich" dangerouslySetInnerHTML={{ __html: tracked }} />
      {details ? <p className="mb-space-t">{details}</p> : null}
    </>
  );
}

function SpaceBody({ item, links, button, layout = "side", subhead, html, eyebrow, buttonWidth = "auto", buttonSize = "normal" }: { item: SpaceItem; links: AdLinks; button?: string | null; layout?: SpaceLayout; subhead?: string; html?: string; eyebrow?: string; buttonWidth?: ButtonWidth; buttonSize?: "normal" | "large" }) {
  const href = item.link ? links.href(item.link) : null;
  const rel = "nofollow sponsored noopener";
  const headline = item.headline ? (
    href ? (
      <a className="mb-space-h" href={href} rel={rel}>
        {item.headline}
      </a>
    ) : (
      <span className="mb-space-h" style={{ textDecoration: "none" }}>
        {item.headline}
      </span>
    )
  ) : null;
  const sub = subhead ? <p className="mb-space-sub">{subhead}</p> : null;
  const label = eyebrow ? <p className="mb-space-eyebrow">{eyebrow}</p> : null;
  const details =
    href && !button ? (
      <a href={href} rel={rel}>
        Details here
      </a>
    ) : null;
  const text = html ? <AdRichText html={html} links={links} details={details} /> : item.text ? <AdText text={item.text} href={href} rel={rel} details={details} /> : details ? <p className="mb-space-t">{details}</p> : null;
  const cta =
    href && button ? (
      <div className={`mb-space-cta${buttonWidth === "auto" ? "" : ` mb-space-cta-${buttonWidth}`}${buttonSize === "large" ? " mb-space-cta-large" : ""}`}>
        <a className="mb-btn mb-space-btn" href={href} rel={rel}>
          {button}
        </a>
      </div>
    ) : null;
  const image = item.imageId ? (
    <div className="mb-space-img">
      {href ? (
        <a href={href} rel={rel} aria-hidden tabIndex={-1}>
          <img src={links.imageSrc(item.imageId)} alt="" loading="lazy" />
        </a>
      ) : (
        <img src={links.imageSrc(item.imageId)} alt="" loading="lazy" />
      )}
    </div>
  ) : null;
  if (layout === "top" || layout === "left")
    return (
      <div className={`mb-space ${layout === "top" ? "mb-space-top" : "mb-space-wrap"}`}>
        {label}
        {headline}
        {sub}
        {image}
        {text}
        {cta}
      </div>
    );
  return (
    <div className="mb-space">
      <div className="mb-space-body">
        {label}
        {headline}
        {sub}
        {text}
        {cta}
      </div>
      {image}
    </div>
  );
}

/** A custom ad: the T-Letter text ad (grey box or plain link, optional sponsor line), a space ad (headline, image, text, link or button), a ribbon space ad (news card) or a stack of space ads under a header. */
export function CustomAdView({ ad, links }: { ad: CustomAd; links: AdLinks }) {
  if (ad.type === "text") return <TextAd text={ad.text} href={ad.link ? links.href(ad.link) : null} sponsor={ad.sponsor} look={ad.look} />;
  if (ad.type === "ribbon") return <RibbonAd ad={ad} links={links} />;
  const boxed = ad.bg || ad.border;
  // Colors are validated #rrggbb and sizes are clamped numbers (custom-ads.ts). The link color replaces the page's link color inside this ad only.
  const vars: Record<string, string> = {};
  if (ad.linkColor) vars["--mb-accent"] = ad.linkColor;
  if (ad.align !== "left") vars["--mb-ad-align"] = ad.align;
  if (ad.headlineSize) vars["--mb-ad-h"] = `${ad.headlineSize}px`;
  if (ad.textSize) vars["--mb-ad-t"] = `${ad.textSize}px`;
  if (ad.buttonColor) {
    vars["--mb-ad-button"] = ad.buttonColor;
    vars["--mb-ad-button-ink"] = contrastText(ad.buttonColor);
  }
  const style: CSSProperties | undefined =
    boxed || Object.keys(vars).length ? ({ ...(boxed ? { background: ad.bg ?? "transparent", border: ad.border ? `${ad.borderWidth ?? 2}px solid ${ad.border}` : "0", padding: "16px 18px" } : {}), ...vars } as CSSProperties) : undefined;
  if (ad.type === "space") {
    return (
      <aside className="mb-spacead" data-ad="space" style={style}>
        <SpaceBody item={ad} links={links} button={ad.button} layout={ad.layout} subhead={ad.subhead} html={ad.html} eyebrow={ad.eyebrow} buttonWidth={ad.buttonWidth} buttonSize={ad.buttonSize} />
      </aside>
    );
  }
  return (
    <aside className="mb-spacead mb-stack" data-ad="stack" style={style}>
      {ad.header ? <p className="mb-stack-h">{ad.header}</p> : null}
      {ad.items.map((item, index) => (
        <div key={index} className="mb-stack-item">
          <SpaceBody item={item} links={links} />
        </div>
      ))}
    </aside>
  );
}

export type ArticleProps = {
  look: Look;
  date: string;
  title: string;
  /** Sanitized body HTML up to the [content ad] shortcode (all of it when there is none). */
  bodyBefore: string;
  /** Sanitized body HTML after the shortcode; null = no shortcode. */
  bodyAfter: string | null;
  contentAd: ReactNode;
  actionToTake: string | null;
  actionSecondary: string | null;
  button: { text: string; href: string } | null;
  /** The bottom ad and where it goes around the "Action to take" box. */
  bottomAd?: ReactNode;
  bottomPosition?: "before" | "after";
};

export function PostArticle({ look, date, title, bodyBefore, bodyAfter, contentAd, actionToTake, actionSecondary, button, bottomAd, bottomPosition = "after" }: ArticleProps) {
  const style = look.theme.action;
  const bottom = bottomAd ? <div className="mb-bottom-ad">{bottomAd}</div> : null;
  return (
    <article className="mb-card">
      <p className="mb-date">{date}</p>
      {title ? <h1 className="mb-title">{title}</h1> : null}
      {bodyBefore ? <div className="mb-body rte-content" dangerouslySetInnerHTML={{ __html: bodyBefore }} /> : null}
      {bodyAfter !== null && contentAd ? <div className="mb-inline-ad">{contentAd}</div> : null}
      {bodyAfter ? <div className="mb-body rte-content" dangerouslySetInnerHTML={{ __html: bodyAfter }} /> : null}
      {bottomPosition === "before" ? bottom : null}
      {actionToTake?.trim() ? (
        <div className={`mb-action ${style}`}>
          <p className="mb-action-line">
            {style === "tletter" ? <strong>Action to take: </strong> : <span className="mb-action-label">Action to take</span>}
            <span className="mb-action-text">{actionToTake}</span>
          </p>
          {actionSecondary?.trim() ? <p className="mb-action-secondary">{actionSecondary}</p> : null}
          {button ? (
            <a className="mb-btn" href={button.href} rel="noopener">
              {button.text}
            </a>
          ) : null}
        </div>
      ) : button ? (
        <a className="mb-btn" href={button.href} rel="noopener">
          {button.text}
        </a>
      ) : null}
      {bottomPosition === "after" ? bottom : null}
    </article>
  );
}

export type ArchiveLink = { href: string; title: string; date: string; excerpt?: string };

/**
 * The T-Letter footer: one row (name · © company · View Archives) that opens the
 * archive under it, with no JavaScript (a native <details>).
 */
export function TLetterFooter({ siteName, companyName, archives }: { siteName: string; companyName: string; archives: ArchiveLink[] }) {
  const year = new Date().getFullYear();
  if (!archives.length) {
    return (
      <div className="mb-foot">
        <span>{siteName}</span>
        <span>
          © {year} {companyName}
        </span>
        <span />
      </div>
    );
  }
  return (
    <details className="mb-arch">
      <summary className="mb-foot">
        <span>{siteName}</span>
        <span>
          © {year} {companyName}
        </span>
        <span>View Archives</span>
      </summary>
      <ul>
        {archives.map((item) => (
          <li key={item.href}>
            <a href={item.href}>
              {item.title}
              <span className="mb-arch-date">{item.date}</span>
            </a>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** The classic archive card (older posts with excerpts). */
export function ArchiveCard({ archives }: { archives: ArchiveLink[] }) {
  if (!archives.length) return null;
  return (
    <section className="mb-archive">
      <h2>Archive</h2>
      <ul>
        {archives.map((item) => (
          <li key={item.href}>
            <a href={item.href}>
              <span className="mb-arch-date">{item.date}</span>
              <strong style={{ display: "block", overflowWrap: "anywhere" }}>{item.title}</strong>
              {item.excerpt ? <span className="mb-ex">{item.excerpt}</span> : null}
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function SubscribeBox({ title, tagline, href, cta }: { title: string; tagline: string; href: string; cta: string }) {
  return (
    <aside className="mb-sub">
      <p className="mb-sub-title">{title}</p>
      {tagline ? <p className="mb-sub-tag">{tagline}</p> : null}
      <a href={href}>{cta}</a>
    </aside>
  );
}
