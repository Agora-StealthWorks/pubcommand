/**
 * Funnel design tokens (Design tab) and the CSS generated from them. PURE and
 * browser-safe.
 *
 * Everything a public funnel page looks like comes from one validated `Design`:
 * header, page, content box (text modules + custom pages), navigation tiles and
 * footer. `normalizeDesign` is the only way in: every colour is a #rrggbb hex,
 * every number is clamped and every choice comes from an allow-list, so
 * `designCss` can write the values straight into a <style> tag with no way to
 * inject CSS or markup. Image addresses go through `cssUrl`, which accepts only
 * same-site paths and https URLs made of safe characters.
 */
import { contrastText, isHexColor, isHttpUrl } from "./checks";

export const FONTS = {
  system: { label: "System (clean sans-serif)", stack: 'system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif', google: null },
  serif: { label: "Classic serif", stack: 'Georgia, Cambria, "Times New Roman", Times, serif', google: null },
  inter: { label: "Inter", stack: '"Inter", system-ui, sans-serif', google: "Inter:wght@400;500;600;700;800" },
  montserrat: { label: "Montserrat", stack: '"Montserrat", system-ui, sans-serif', google: "Montserrat:wght@400;500;600;700;800" },
  lato: { label: "Lato", stack: '"Lato", system-ui, sans-serif', google: "Lato:wght@400;700;900" },
  merriweather: { label: "Merriweather (serif)", stack: '"Merriweather", Georgia, serif', google: "Merriweather:wght@400;700;900" },
  playfair: { label: "Playfair Display (serif)", stack: '"Playfair Display", Georgia, serif', google: "Playfair+Display:wght@400;600;700;800" },
  instrument_serif: { label: "Instrument Serif (serif)", stack: '"Instrument Serif", Georgia, serif', google: "Instrument+Serif:ital@0;1" },
  instrument_sans: { label: "Instrument Sans", stack: '"Instrument Sans", system-ui, sans-serif', google: "Instrument+Sans:wght@400;500;600;700" },
  dm_serif: { label: "DM Serif Display (serif)", stack: '"DM Serif Display", Georgia, serif', google: "DM+Serif+Display:ital@0;1" },
  source_serif: { label: "Source Serif 4 (serif)", stack: '"Source Serif 4", Georgia, serif', google: "Source+Serif+4:wght@400;600;700;800" },
  oswald: { label: "Oswald (condensed)", stack: '"Oswald", "Arial Narrow", sans-serif', google: "Oswald:wght@400;500;600;700" },
  roboto: { label: "Roboto", stack: '"Roboto", system-ui, sans-serif', google: "Roboto:wght@400;500;700;900" },
  open_sans: { label: "Open Sans", stack: '"Open Sans", system-ui, sans-serif', google: "Open+Sans:wght@400;600;700;800" },
} as const;
export type FontKey = keyof typeof FONTS;
export const FONT_KEYS = Object.keys(FONTS) as FontKey[];

export const GRADIENT_DIRS = ["to right", "to bottom", "135deg", "45deg"] as const;
export const IMAGE_FITS = ["fill", "fit", "tile"] as const;
export const IMAGE_POSITIONS = ["center", "top", "bottom", "left", "right"] as const;
export const HEADER_WIDTHS = ["standard", "wide", "full"] as const;
export const ALIGNS = ["left", "center", "right"] as const;
export const LOGO_LINKS = ["none", "home", "url"] as const;
export const BUTTON_STYLES = ["fill", "outline"] as const;
export const THUMB_STYLES = ["rounded", "square", "pill"] as const;
export const ACTIVE_STYLES = ["ring", "underline", "bold"] as const;
export const LOCKED_STYLES = ["lock_dim", "lock", "dim"] as const;
export const NAV_FADES = ["others", "locked", "none"] as const;
export const BUTTON_SIZES = ["md", "lg", "xl"] as const;
export const COUNTDOWN_SIZES = ["sm", "md", "lg"] as const;
export const LABEL_FONTS = ["body", "heading"] as const;
export const TITLE_PLACEMENTS = ["above", "below"] as const;

type OneOf<T extends readonly string[]> = T[number];

export type FooterLink = { label: string; url: string };

export type Design = {
  header: {
    bg: string;
    /** Second colour: set = a gradient from bg to bg2. */
    bg2: string | null;
    gradientDir: OneOf<typeof GRADIENT_DIRS>;
    imageAssetId: string | null;
    imageUrl: string | null;
    imageFit: OneOf<typeof IMAGE_FITS>;
    imagePos: OneOf<typeof IMAGE_POSITIONS>;
    /** Header colour laid over the image, 0–100 %. */
    dim: number;
    paddingY: number;
    width: OneOf<typeof HEADER_WIDTHS>;
    logoHeight: number;
    /** 0 = automatic (the desktop height, capped to the phone width). */
    logoHeightMobile: number;
    logoAlign: OneOf<typeof ALIGNS>;
    logoLink: OneOf<typeof LOGO_LINKS>;
    logoLinkUrl: string | null;
    /** Header colour strength, 0–100 % (below 100 the page shows through). */
    bgOpacity: number;
    /** Keep the header at the top while scrolling. */
    sticky: boolean;
    /** A separate logo for phones (under 768 px); none = the main logo. */
    logoMobileAssetId: string | null;
    logoMobileUrl: string | null;
  };
  page: {
    bg: string;
    imageAssetId: string | null;
    imageUrl: string | null;
    text: string;
    accent: string;
    /** Second accent (e.g. gold): buttons, badges and accent text that pick it. null = the accent. */
    accent2: string | null;
    /** Highlight colour (e.g. red): urgency text, "was" prices, crossed-off lines. null = the accent. */
    highlight: string | null;
    /** Text on accent buttons; null = automatic contrast. */
    buttonText: string | null;
    buttonRadius: number;
    buttonStyle: OneOf<typeof BUTTON_STYLES>;
    font: FontKey;
    /** Headings (titles, block headings, prices). null = the body font. */
    headingFont: FontKey | null;
    /** Max width of the page column (video, text, blocks), px. */
    contentWidth: number;
    /** Max width of the video + episode list layout, px. */
    splitWidth: number;
    /** Width of the episode list beside the video, px. */
    listWidth: number;
    /** Corner rounding of the video frame, px. */
    videoRadius: number;
    /** Padding around the video inside its frame, px (0 = edge to edge, no frame). */
    videoPadding: number;
    /** Button colour on hover; null = slightly faded. */
    buttonHover: string | null;
    buttonSize: OneOf<typeof BUTTON_SIZES>;
    buttonUppercase: boolean;
    /** Module pages: the title above the video, or below it with the locked download buttons on its right. */
    titlePlacement: OneOf<typeof TITLE_PLACEMENTS>;
  };
  content: {
    bg: string;
    /** null = the page text colour. */
    text: string | null;
    /** null = the accent colour. */
    link: string | null;
    border: string;
    borderWidth: number;
    radius: number;
    padding: number;
  };
  nav: {
    bg: string | null;
    text: string | null;
    thumbWidth: number;
    thumbStyle: OneOf<typeof THUMB_STYLES>;
    activeStyle: OneOf<typeof ACTIVE_STYLES>;
    lockedStyle: OneOf<typeof LOCKED_STYLES>;
    fade: OneOf<typeof NAV_FADES>;
    /** Episode list beside the video: row colour, row hover colour, line between rows, status text and play circle colours. null = automatic. */
    rowBg: string | null;
    rowHoverBg: string | null;
    rowBorder: string | null;
    statusColor: string | null;
    playColor: string | null;
    /** Status line ("Expires in…") size in px and weight. */
    statusSize: number;
    /** null = automatic (the open episode's status in bold), false = never bold, true = always bold. */
    statusBold: boolean | null;
    /** Blur on locked / expired thumbnails, px. */
    blur: number;
  };
  /** Countdowns (flip clock and boxes): the message font, tile size, captions and colons. */
  countdown: {
    labelFont: OneOf<typeof LABEL_FONTS>;
    size: OneOf<typeof COUNTDOWN_SIZES>;
    captions: boolean;
    colons: boolean;
  };
  /** Sharing: the image and text shown when a funnel link is shared (Facebook, X, iMessage…). */
  share: {
    imageAssetId: string | null;
    imageUrl: string | null;
    description: string;
  };
  footer: {
    bg: string;
    text: string;
    showLogo: boolean;
    logoAssetId: string | null;
    logoUrl: string | null;
    /** null = the header logo height. */
    logoHeight: number | null;
    links: FooterLink[];
  };
};

/** Old flat columns on the funnel row, used when the design JSON lacks a value. */
export type LegacyDesign = { headerBg?: string | null; pageBg?: string | null; textColor?: string | null; accentColor?: string | null; logoHeight?: number | null };

export const DEFAULT_DESIGN: Design = {
  header: {
    bg: "#111827",
    bg2: null,
    gradientDir: "to right",
    imageAssetId: null,
    imageUrl: null,
    imageFit: "fill",
    imagePos: "center",
    dim: 40,
    paddingY: 14,
    width: "standard",
    logoHeight: 40,
    logoHeightMobile: 0,
    logoAlign: "center",
    logoLink: "home",
    logoLinkUrl: null,
    bgOpacity: 100,
    sticky: false,
    logoMobileAssetId: null,
    logoMobileUrl: null,
  },
  page: { bg: "#f5f6f8", imageAssetId: null, imageUrl: null, text: "#1f2937", accent: "#1d4ed8", accent2: null, highlight: null, buttonText: null, buttonRadius: 8, buttonStyle: "fill", font: "system", headingFont: null, contentWidth: 960, splitWidth: 1440, listWidth: 440, videoRadius: 0, videoPadding: 20, buttonHover: null, buttonSize: "md", buttonUppercase: false, titlePlacement: "above" },
  content: { bg: "#ffffff", text: null, link: null, border: "#e5e7eb", borderWidth: 1, radius: 12, padding: 20 },
  nav: { bg: null, text: null, thumbWidth: 160, thumbStyle: "rounded", activeStyle: "ring", lockedStyle: "lock_dim", fade: "locked", rowBg: null, rowHoverBg: null, rowBorder: null, statusColor: null, playColor: null, statusSize: 13, statusBold: null, blur: 7 },
  countdown: { labelFont: "body", size: "md", captions: true, colons: true },
  share: { imageAssetId: null, imageUrl: null, description: "" },
  footer: { bg: "#ffffff", text: "#4b5563", showLogo: false, logoAssetId: null, logoUrl: null, logoHeight: null, links: [] },
};

/**
 * The look a NEW funnel starts with: the old Launch Funnels app's defaults
 * (dark #222 header with the logo on the left and not clickable, white page,
 * light grey navigation where every tile but the current one is faded, square
 * thumbnails, green accent, 3px buttons). Stored on the funnel when it is
 * created, so existing funnels, whose missing values fall back to
 * DEFAULT_DESIGN, keep exactly the look they have today.
 */
export const NEW_FUNNEL_DESIGN: Design = {
  header: { ...DEFAULT_DESIGN.header, bg: "#222222", logoAlign: "left", logoLink: "none", logoHeight: 44, dim: 0, paddingY: 14, width: "standard" },
  page: { ...DEFAULT_DESIGN.page, bg: "#ffffff", text: "#2b2b2b", accent: "#7fbf6e", buttonText: "#ffffff", buttonRadius: 3, buttonStyle: "fill", font: "system" },
  content: { ...DEFAULT_DESIGN.content, bg: "#ffffff", border: "#e3e3e3", borderWidth: 1, radius: 6 },
  nav: { ...DEFAULT_DESIGN.nav, bg: "#f2f2f2", thumbWidth: 160, thumbStyle: "square", activeStyle: "ring", lockedStyle: "lock_dim", fade: "others" },
  footer: { ...DEFAULT_DESIGN.footer, bg: "#ffffff", text: "#777777", showLogo: false },
  countdown: { ...DEFAULT_DESIGN.countdown },
  share: { ...DEFAULT_DESIGN.share },
};

/** The other new-funnel settings that follow the old app (colour columns outside the design JSON). */
export const NEW_FUNNEL_COLUMNS = {
  headerBg: "#222222",
  pageBg: "#ffffff",
  textColor: "#2b2b2b",
  accentColor: "#7fbf6e",
  logoHeight: 44,
  waitlistBg: "#111827",
  waitlistText: "#ffffff",
  countdownBoxBg: "#ffffff",
  countdownDigit: "#111827",
  agendaBg: "#ffffff",
  agendaText: "#1f2937",
  hostsBg: "#f3f4f6",
  hostsTitleColor: "#111827",
  deadlineBarBg: "#e11d2a",
  deadlineBarColor: "#ffffff",
} as const;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function obj(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function hex(value: unknown, fallback: string): string {
  return typeof value === "string" && isHexColor(value) ? value.trim().toLowerCase() : fallback;
}

/** A colour that may be unset: "" / null = unset; anything invalid keeps the fallback. */
function hexOrNull(value: unknown, fallback: string | null): string | null {
  if (value === null || value === "") return null;
  return typeof value === "string" && isHexColor(value) ? value.trim().toLowerCase() : fallback;
}

function num(value: unknown, fallback: number, min: number, max: number): number {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : fallback;
}

function pick<T extends readonly string[]>(value: unknown, allowed: T, fallback: T[number]): T[number] {
  return typeof value === "string" && (allowed as readonly string[]).includes(value) ? value : fallback;
}

function uuidOrNull(value: unknown): string | null {
  return typeof value === "string" && UUID_RE.test(value) ? value.toLowerCase() : null;
}

function httpsOrNull(value: unknown): string | null {
  return typeof value === "string" && /^https:\/\//i.test(value.trim()) && isHttpUrl(value) ? value.trim().slice(0, 1000) : null;
}

function httpOrNull(value: unknown): string | null {
  return typeof value === "string" && isHttpUrl(value) ? value.trim().slice(0, 1000) : null;
}

function links(value: unknown): FooterLink[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => obj(item))
    .map((item) => ({ label: typeof item.label === "string" ? item.label.replace(/\s+/g, " ").trim().slice(0, 60) : "", url: httpOrNull(item.url) ?? "" }))
    .filter((item) => item.label && item.url)
    .slice(0, 8);
}

/**
 * A partial design (e.g. from an agent sending only page.font) laid over the saved one,
 * section by section: fields left out keep their saved values. No patch = the saved design.
 */
export function mergeDesignInput(saved: unknown, patch: unknown): Record<string, unknown> {
  const base = obj(saved);
  const next = obj(patch);
  const out: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(next)) {
    out[key] = value && typeof value === "object" && !Array.isArray(value) ? { ...obj(base[key]), ...(value as Record<string, unknown>) } : value;
  }
  return out;
}

/** The complete, validated design. Missing values fall back to the legacy columns, then defaults. */
export function normalizeDesign(raw: unknown, legacy: LegacyDesign = {}): Design {
  const d = DEFAULT_DESIGN;
  const input = obj(raw);
  const header = obj(input.header);
  const page = obj(input.page);
  const content = obj(input.content);
  const nav = obj(input.nav);
  const footer = obj(input.footer);
  const countdown = obj(input.countdown);
  const share = obj(input.share);
  const legacyHeader = hex(legacy.headerBg, d.header.bg);
  const legacyLogo = num(legacy.logoHeight, d.header.logoHeight, 16, 240);
  return {
    header: {
      bg: hex(header.bg, legacyHeader),
      bg2: hexOrNull(header.bg2, null),
      gradientDir: pick(header.gradientDir, GRADIENT_DIRS, d.header.gradientDir),
      imageAssetId: uuidOrNull(header.imageAssetId),
      imageUrl: httpsOrNull(header.imageUrl),
      imageFit: pick(header.imageFit, IMAGE_FITS, d.header.imageFit),
      imagePos: pick(header.imagePos, IMAGE_POSITIONS, d.header.imagePos),
      dim: num(header.dim, d.header.dim, 0, 100),
      paddingY: num(header.paddingY, d.header.paddingY, 0, 120),
      width: pick(header.width, HEADER_WIDTHS, d.header.width),
      logoHeight: num(header.logoHeight, legacyLogo, 16, 240),
      logoHeightMobile: num(header.logoHeightMobile, 0, 0, 200),
      logoAlign: pick(header.logoAlign, ALIGNS, d.header.logoAlign),
      logoLink: pick(header.logoLink, LOGO_LINKS, d.header.logoLink),
      logoLinkUrl: httpOrNull(header.logoLinkUrl),
      bgOpacity: num(header.bgOpacity, 100, 0, 100),
      sticky: typeof header.sticky === "boolean" ? header.sticky : false,
      logoMobileAssetId: uuidOrNull(header.logoMobileAssetId),
      logoMobileUrl: httpsOrNull(header.logoMobileUrl),
    },
    page: {
      bg: hex(page.bg, hex(legacy.pageBg, d.page.bg)),
      imageAssetId: uuidOrNull(page.imageAssetId),
      imageUrl: httpsOrNull(page.imageUrl),
      text: hex(page.text, hex(legacy.textColor, d.page.text)),
      accent: hex(page.accent, hex(legacy.accentColor, d.page.accent)),
      buttonText: hexOrNull(page.buttonText, null),
      buttonRadius: num(page.buttonRadius, d.page.buttonRadius, 0, 40),
      buttonStyle: pick(page.buttonStyle, BUTTON_STYLES, d.page.buttonStyle),
      font: pick(page.font, FONT_KEYS, d.page.font) as FontKey,
      accent2: hexOrNull(page.accent2, null),
      highlight: hexOrNull(page.highlight, null),
      headingFont: typeof page.headingFont === "string" && (FONT_KEYS as string[]).includes(page.headingFont) ? (page.headingFont as FontKey) : null,
      contentWidth: num(page.contentWidth, d.page.contentWidth, 600, 1600),
      splitWidth: num(page.splitWidth, d.page.splitWidth, 900, 1920),
      listWidth: num(page.listWidth, d.page.listWidth, 240, 640),
      videoRadius: num(page.videoRadius, d.page.videoRadius, 0, 40),
      videoPadding: num(page.videoPadding, d.page.videoPadding, 0, 48),
      buttonHover: hexOrNull(page.buttonHover, null),
      buttonSize: pick(page.buttonSize, BUTTON_SIZES, "md"),
      buttonUppercase: typeof page.buttonUppercase === "boolean" ? page.buttonUppercase : false,
      titlePlacement: pick(page.titlePlacement, TITLE_PLACEMENTS, "above"),
    },
    content: {
      bg: hex(content.bg, d.content.bg),
      text: hexOrNull(content.text, null),
      link: hexOrNull(content.link, null),
      border: hex(content.border, d.content.border),
      borderWidth: num(content.borderWidth, d.content.borderWidth, 0, 8),
      radius: num(content.radius, d.content.radius, 0, 40),
      padding: num(content.padding, d.content.padding, 0, 64),
    },
    nav: {
      bg: hexOrNull(nav.bg, null),
      text: hexOrNull(nav.text, null),
      thumbWidth: num(nav.thumbWidth, d.nav.thumbWidth, 80, 320),
      thumbStyle: pick(nav.thumbStyle, THUMB_STYLES, d.nav.thumbStyle),
      activeStyle: pick(nav.activeStyle, ACTIVE_STYLES, d.nav.activeStyle),
      lockedStyle: pick(nav.lockedStyle, LOCKED_STYLES, d.nav.lockedStyle),
      fade: pick(nav.fade, NAV_FADES, d.nav.fade),
      rowBg: hexOrNull(nav.rowBg, null),
      rowHoverBg: hexOrNull(nav.rowHoverBg, null),
      rowBorder: hexOrNull(nav.rowBorder, null),
      statusColor: hexOrNull(nav.statusColor, null),
      playColor: hexOrNull(nav.playColor, null),
      statusSize: num(nav.statusSize, 13, 10, 20),
      statusBold: typeof nav.statusBold === "boolean" ? nav.statusBold : null,
      blur: num(nav.blur, 7, 0, 24),
    },
    countdown: {
      labelFont: pick(countdown.labelFont, LABEL_FONTS, "body"),
      size: pick(countdown.size, COUNTDOWN_SIZES, "md"),
      captions: typeof countdown.captions === "boolean" ? countdown.captions : true,
      colons: typeof countdown.colons === "boolean" ? countdown.colons : true,
    },
    share: {
      imageAssetId: uuidOrNull(share.imageAssetId),
      imageUrl: httpsOrNull(share.imageUrl),
      description: typeof share.description === "string" ? share.description.replace(/\s+/g, " ").trim().slice(0, 300) : "",
    },
    footer: {
      bg: hex(footer.bg, d.footer.bg),
      text: hex(footer.text, d.footer.text),
      showLogo: typeof footer.showLogo === "boolean" ? footer.showLogo : d.footer.showLogo,
      logoAssetId: uuidOrNull(footer.logoAssetId),
      logoUrl: httpsOrNull(footer.logoUrl),
      logoHeight: footer.logoHeight === null || footer.logoHeight === "" || footer.logoHeight === undefined ? null : num(footer.logoHeight, 40, 12, 240),
      links: links(footer.links),
    },
  };
}

/**
 * A value safe inside CSS `url("…")`: a same-site path or an https URL, made
 * only of characters that cannot close the string or the function. Null otherwise.
 */
export function cssUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  const text = value.trim();
  if (text.length > 1000) return null;
  const safe = /^[A-Za-z0-9\-._~:/?#[\]@!$&*+,;=%]+$/;
  if (!safe.test(text)) return null;
  if (text.startsWith("/") && !text.startsWith("//")) return text;
  return /^https:\/\//i.test(text) && isHttpUrl(text) ? text : null;
}

/** The Google Fonts stylesheet for the design's fonts (body and headings), or null for system fonts only. */
export function fontHref(design: Pick<Design, "page">): string | null {
  const families = [...new Set([design.page.font, design.page.headingFont].filter((key): key is FontKey => Boolean(key)).map((key): string | null => FONTS[key]?.google ?? null).filter((family): family is string => Boolean(family)))];
  return families.length ? `https://fonts.googleapis.com/css2?${families.map((family) => `family=${family}`).join("&")}&display=swap` : null;
}

const FIT_CSS: Record<Design["header"]["imageFit"], string> = { fill: "background-size:cover;background-repeat:no-repeat", fit: "background-size:contain;background-repeat:no-repeat", tile: "background-size:auto;background-repeat:repeat" };
const WIDTH_CSS: Record<Design["header"]["width"], string> = { standard: "960px", wide: "1280px", full: "none" };
const JUSTIFY: Record<Design["header"]["logoAlign"], string> = { left: "flex-start", center: "center", right: "flex-end" };
const THUMB_RADIUS: Record<Design["nav"]["thumbStyle"], string> = { rounded: "10px", square: "0", pill: "999px" };

/** #rrggbb + alpha 0–1 → rgba(). Input already validated. */
function rgba(hexColor: string, alpha: number): string {
  const value = hexColor.slice(1);
  const [r, g, b] = [0, 2, 4].map((start) => parseInt(value.slice(start, start + 2), 16));
  return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, alpha)).toFixed(2)})`;
}

export type DesignImages = { header?: string | null; page?: string | null };

/**
 * The stylesheet for one public funnel page, scoped under `.pcf`. Re-validates
 * its input, so it is safe even when handed an unchecked object.
 */
export function designCss(input: Design | unknown, images: DesignImages = {}): string {
  const d = normalizeDesign(input);
  const h = d.header;
  const accentText = d.page.buttonText ?? contrastText(d.page.accent);
  const accent2 = d.page.accent2 ?? d.page.accent;
  const highlight = d.page.highlight ?? d.page.accent;
  const headingStack = FONTS[d.page.headingFont ?? d.page.font].stack;
  const headerText = contrastText(h.bg);
  const headerFill = h.bg2 ? `linear-gradient(${h.gradientDir},${h.bg},${h.bg2})` : h.bg;
  const headerImage = cssUrl(images.header);
  const pageImage = cssUrl(images.page);
  const contentText = d.content.text ?? d.page.text;
  const contentLink = d.content.link ?? d.page.accent;
  const navText = d.nav.text ?? d.page.text;
  const mobileLogo = h.logoHeightMobile > 0 ? `${h.logoHeightMobile}px` : `${Math.min(h.logoHeight, 64)}px`;
  const dim = h.dim / 100;
  const overlay = h.bg2 ? `linear-gradient(${h.gradientDir},${rgba(h.bg, dim)},${rgba(h.bg2, dim)})` : `linear-gradient(${rgba(h.bg, dim)},${rgba(h.bg, dim)})`;

  const rules: string[] = [
    `.pcf{--pcf-page-bg:${d.page.bg};--pcf-text:${d.page.text};--pcf-accent:${d.page.accent};--pcf-accent-text:${accentText};--pcf-radius:${d.page.buttonRadius}px;--pcf-header-bg:${h.bg};--pcf-header-text:${headerText};--pcf-content-bg:${d.content.bg};--pcf-content-text:${contentText};--pcf-content-link:${contentLink};--pcf-content-border:${d.content.border};--pcf-nav-text:${navText};--pcf-thumb-w:${d.nav.thumbWidth}px;--pcf-footer-bg:${d.footer.bg};--pcf-footer-text:${d.footer.text};--pcf-accent2:${accent2};--pcf-accent2-text:${contrastText(accent2)};--pcf-highlight:${highlight};--pcf-highlight-text:${contrastText(highlight)};--pcf-heading-font:${headingStack};--pcf-content-w:${d.page.contentWidth}px;--pcf-split-w:${d.page.splitWidth}px;--pcf-list-w:${d.page.listWidth}px;--pcf-video-r:${d.page.videoRadius}px;--pcf-video-pad:${d.page.videoPadding}px;background-color:${d.page.bg};color:${d.page.text};font-family:${FONTS[d.page.font].stack}}`,
    pageImage ? `.pcf{background-image:url("${pageImage}");background-size:cover;background-position:center top;background-attachment:scroll}` : "",
    headerImage
      ? `.pcf-header{background-color:${h.bg};background-image:${overlay},url("${headerImage}");${FIT_CSS[h.imageFit]};background-position:${h.imagePos};color:${headerText}}`
      : `.pcf-header{background:${headerFill};color:${headerText}}`,
    `.pcf-header-inner{max-width:${WIDTH_CSS[h.width]};margin:0 auto;display:flex;align-items:center;justify-content:${JUSTIFY[h.logoAlign]};padding:${h.paddingY}px 16px}`,
    `.pcf-logo{display:block;height:auto;width:auto;max-width:100%;max-height:${h.logoHeight}px}`,
    `@media (max-width:640px){.pcf-header-inner{padding:${Math.min(h.paddingY, 24)}px 16px}.pcf-logo{max-height:${mobileLogo}}}`,
    `.pcf-btn{display:inline-flex;align-items:center;justify-content:center;min-height:48px;max-width:100%;padding:12px 24px;border-radius:var(--pcf-radius);font-weight:700;text-align:center;border:2px solid var(--pcf-accent);${d.page.buttonStyle === "outline" ? "background:transparent;color:var(--pcf-accent)" : "background:var(--pcf-accent);color:var(--pcf-accent-text)"}}`,
    d.page.buttonHover ? `.pcf-btn:hover{opacity:1;background:${d.page.buttonHover};border-color:${d.page.buttonHover}}` : `.pcf-btn:hover{opacity:.9}`,
    `.pcf-btn:focus-visible{outline:none;box-shadow:0 0 0 4px ${rgba(d.page.accent, 0.45)}}`,
    d.page.buttonSize === "lg" ? `.pcf-btn{min-height:54px;padding:16px 40px;font-size:17px}` : d.page.buttonSize === "xl" ? `.pcf-btn{min-height:58px;padding:16px 64px;font-size:18px}` : "",
    `.pcf-btn.is-md{min-height:48px;padding:12px 24px;font-size:16px}.pcf-btn.is-lg{min-height:54px;padding:16px 40px;font-size:17px}.pcf-btn.is-xl{min-height:58px;padding:16px 64px;font-size:18px}`,
    d.page.buttonUppercase ? `.pcf-btn{text-transform:uppercase;letter-spacing:.02em}` : "",
    `.pcf-btn.is-accent2{border-color:var(--pcf-accent2);${d.page.buttonStyle === "outline" ? "background:transparent;color:var(--pcf-accent2)" : "background:var(--pcf-accent2);color:var(--pcf-accent2-text)"}}`,
    `.pcf-btn.is-highlight{border-color:var(--pcf-highlight);${d.page.buttonStyle === "outline" ? "background:transparent;color:var(--pcf-highlight)" : "background:var(--pcf-highlight);color:var(--pcf-highlight-text)"}}`,
    `.pcf-accent2{color:var(--pcf-accent2)}.pcf-highlight{color:var(--pcf-highlight)}`,
    `.pcf h1,.pcf h2,.pcf h3,.pcf .pcf-title,.pcf .pcf-heading{font-family:var(--pcf-heading-font)}`,
    d.page.videoPadding === 0 ? `.pcf-frame{background:transparent;border:0}` : "",
    `.pcf-btn-quiet{display:inline-flex;align-items:center;min-height:44px;padding:8px 18px;border-radius:var(--pcf-radius);border:2px solid var(--pcf-accent);color:var(--pcf-accent);font-weight:700}`,
    `.pcf-content{background:${d.content.bg};color:${contentText};border:${d.content.borderWidth}px solid ${d.content.border};border-radius:${d.content.radius}px;padding:${d.content.padding}px}`,
    `.pcf-content a{color:${contentLink}}`,
    `.pcf-content a.pcf-btn{color:${d.page.buttonStyle === "outline" ? "var(--pcf-accent)" : "var(--pcf-accent-text)"}}`,
    `.pcf-content a.pcf-btn.is-accent2{color:${d.page.buttonStyle === "outline" ? "var(--pcf-accent2)" : "var(--pcf-accent2-text)"}}.pcf-content a.pcf-btn.is-highlight{color:${d.page.buttonStyle === "outline" ? "var(--pcf-highlight)" : "var(--pcf-highlight-text)"}}`,
    `.pcf-accent{color:var(--pcf-accent)}`,
    `.pcf-nav{${d.nav.bg ? `background:${d.nav.bg};` : ""}color:${navText}}`,
    `.pcf-tile{width:var(--pcf-thumb-w)}@media (max-width:600px){.pcf-tile{width:min(var(--pcf-thumb-w),120px)}}`,
    `.pcf-thumb{border-radius:${THUMB_RADIUS[d.nav.thumbStyle]};overflow:hidden}`,
    d.nav.activeStyle === "ring"
      ? `.pcf-tile[aria-current="page"] .pcf-thumb{box-shadow:0 0 0 3px var(--pcf-accent)}`
      : d.nav.activeStyle === "underline"
        ? `.pcf-tile[aria-current="page"] .pcf-tile-label{border-bottom:3px solid var(--pcf-accent)}`
        : `.pcf-tile[aria-current="page"] .pcf-tile-label{font-weight:800;color:var(--pcf-accent)}`,
    d.nav.fade === "others" ? `.pcf-tile:not([aria-current="page"]){opacity:.7}.pcf-tile:not([aria-current="page"]):hover{opacity:1}` : "",
    d.nav.fade !== "none" ? `.pcf-tile[data-locked="1"]{opacity:${d.nav.lockedStyle === "lock" ? 1 : 0.5}}` : "",
    `.pcf-tile[data-locked="1"] .pcf-lock{display:${d.nav.lockedStyle === "dim" ? "none" : "flex"}}`,
    h.bgOpacity < 100 ? `.pcf-header{background:${h.bg2 ? `linear-gradient(${h.gradientDir},${rgba(h.bg, h.bgOpacity / 100)},${rgba(h.bg2, h.bgOpacity / 100)})` : rgba(h.bg, h.bgOpacity / 100)};backdrop-filter:blur(6px)}` : "",
    h.sticky ? `.pcf-header{position:sticky;top:0;z-index:40}` : "",
    d.nav.rowBg ? `.pcf-eplist{background:${d.nav.rowBg};border-color:${d.nav.rowBorder ?? d.nav.rowBg};color:${contrastText(d.nav.rowBg)}}` : "",
    d.nav.rowHoverBg ? `a.pcf-ep:hover{background:${d.nav.rowHoverBg}}.pcf-ep[aria-current="page"]{background:${d.nav.rowHoverBg}}` : "",
    d.nav.rowBorder ? `.pcf-ep{border-bottom-color:${d.nav.rowBorder}}` : "",
    d.nav.statusColor ? `.pcf-ep-status.is-now,.pcf-tile-status.is-now{color:${d.nav.statusColor}}` : "",
    d.nav.statusSize !== 13 || d.nav.statusBold !== null ? `.pcf-ep-status,.pcf-ep-status.is-now,.pcf-tile-status,.pcf-tile-status.is-now{font-size:${d.nav.statusSize}px;${d.nav.statusBold === true ? "font-weight:700" : d.nav.statusBold === false ? "font-weight:400" : ""}}` : "",
    d.nav.blur !== 7 ? `.pcf-ep-thumb.is-blur img,.pcf-thumb.is-blur img{filter:${d.nav.blur ? `blur(${d.nav.blur}px)` : "none"}}` : "",
    d.nav.playColor ? `.pcf-ep-play{background:${d.nav.playColor};color:${contrastText(d.nav.playColor)}}` : "",
    d.countdown.labelFont === "heading" ? `.pcf-topbar-text,.pcf-ph-title,.pcf-cd-title,.pcf-countdown-h{font-family:var(--pcf-heading-font);font-weight:500}` : "",
    d.countdown.size === "sm" ? `.pcf .pcf-flip{--t-w:24px;--t-h:34px;--t-f:21px}` : d.countdown.size === "lg" ? `.pcf .pcf-flip{--t-w:clamp(38px,6vw,60px);--t-h:clamp(52px,8.2vw,82px);--t-f:clamp(30px,5vw,52px)}` : "",
    d.countdown.captions ? "" : `.pcf-flip-label,.pcf-cd-label{display:none}`,
    d.countdown.colons ? "" : `.pcf-flip-colon{display:none}`,
    `.pcf-footer{background:${d.footer.bg};color:${d.footer.text}}`,
    `.pcf-footer a{color:inherit;text-decoration:underline}`,
  ];
  return rules.filter(Boolean).join("\n");
}

/** Copy the design of one funnel onto another (asset ids are remapped by the caller). */
export function remapDesignAssets(design: Design, remap: (id: string) => string | null): Design {
  const map = (id: string | null) => (id ? remap(id) : null);
  return {
    ...design,
    page: { ...design.page, imageAssetId: map(design.page.imageAssetId) },
    footer: { ...design.footer, logoAssetId: map(design.footer.logoAssetId) },
    header: { ...design.header, imageAssetId: map(design.header.imageAssetId), logoMobileAssetId: map(design.header.logoMobileAssetId) },
    share: { ...design.share, imageAssetId: map(design.share.imageAssetId) },
  };
}

/** Asset ids the design points at (for copying and serving). */
export function designAssetIds(design: Design): string[] {
  return [design.header.imageAssetId, design.header.logoMobileAssetId, design.page.imageAssetId, design.footer.logoAssetId, design.share.imageAssetId].filter((id): id is string => Boolean(id));
}
