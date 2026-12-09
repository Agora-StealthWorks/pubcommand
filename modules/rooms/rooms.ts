/**
 * Pure logic for the Rooms app (no database, no network): labels, form parsing and the theme
 * defaults taken from the brand's branding. The shapes match the Webinar Rooms admin API
 * (webinar-rooms src/lib/schemas.ts).
 */

export const ROOM_MODES = ["LIVE_ONLY", "LIVE_CHAT", "EVERGREEN", "COMMUNITY"] as const;
export type RoomMode = (typeof ROOM_MODES)[number];
export const MODE_LABELS: Record<RoomMode, string> = {
  LIVE_ONLY: "Live only",
  LIVE_CHAT: "Live + chat",
  EVERGREEN: "Evergreen",
  COMMUNITY: "Community",
};
/** What each mode shows viewers. */
export const MODE_HELP: Record<RoomMode, string> = {
  LIVE_ONLY: "The live video and offers, no chat.",
  LIVE_CHAT: "The live video with chat or the Q&A box beside it.",
  EVERGREEN: "A recording that plays like a live show, with a scripted chat.",
  COMMUNITY: "Chat channels only, no video.",
};
/** Modes with a sidebar beside the stream (a chat or the private Q&A box). */
export const MODE_HAS_SIDEBAR: Record<RoomMode, boolean> = { LIVE_ONLY: false, LIVE_CHAT: true, EVERGREEN: true, COMMUNITY: false };

/**
 * The room's mode right now. Webinar Rooms keeps `mode` until something rewrites the row; a mode change
 * whose 3-2-1 countdown has ended (`transitionAt` passed) is already `pendingMode` for viewers.
 */
export function roomModeNow(
  room: { mode: RoomMode; pendingMode: RoomMode | null; transitionAt: string | null },
  now = Date.now(),
): { mode: RoomMode; switchingTo: RoomMode | null } {
  if (!room.pendingMode || !room.transitionAt) return { mode: room.mode, switchingTo: null };
  return new Date(room.transitionAt).getTime() <= now ? { mode: room.pendingMode, switchingTo: null } : { mode: room.mode, switchingTo: room.pendingMode };
}

export const SIDEBARS = ["CHAT", "QA"] as const;
export type Sidebar = (typeof SIDEBARS)[number];
export const SIDEBAR_LABELS: Record<Sidebar, string> = { CHAT: "Chat", QA: "Q&A box" };

export const GATES = ["OPEN", "SIGNUP", "MEMBERS"] as const;
export type Gate = (typeof GATES)[number];
export const GATE_LABELS: Record<Gate, string> = {
  OPEN: "Open: anyone with the link",
  SIGNUP: "Free sign-up (name and email)",
  MEMBERS: "Paid members only",
};

export const CTA_KINDS = ["BUTTON", "BANNER", "PINNED", "POPUP", "HIGHLIGHT"] as const;
export type CtaKind = (typeof CTA_KINDS)[number];
export const CTA_KIND_LABELS: Record<CtaKind, string> = {
  BUTTON: "Button (below video)",
  BANNER: "Banner",
  PINNED: "Pinned note",
  POPUP: "Pop-up",
  HIGHLIGHT: "Highlight",
};
/** Where each kind appears for viewers. */
export const CTA_KIND_HELP: Record<CtaKind, string> = {
  BUTTON: "A button under the video, with an optional box, headline, card logos and small print.",
  BANNER: "A strip across the video.",
  PINNED: "A note pinned at the top of the chat.",
  POPUP: "A box in the middle of the screen.",
  HIGHLIGHT: "A highlighted message in the chat.",
};
/** A one-character mark for each kind on the cards. */
export const CTA_KIND_ICONS: Record<CtaKind, string> = { BUTTON: "▭", BANNER: "▬", PINNED: "📌", POPUP: "◰", HIGHLIGHT: "✦" };

// Button look (Webinar Rooms `style`): the box, the button and what sits under it.
export const CTA_BORDER_STYLES = ["none", "solid", "dashed", "dotted", "double"] as const;
export type CtaBorderStyle = (typeof CTA_BORDER_STYLES)[number];
export const CTA_BORDER_LABELS: Record<CtaBorderStyle, string> = { none: "No border", solid: "Solid", dashed: "Dashed", dotted: "Dotted", double: "Double" };
export const CTA_EFFECTS = ["none", "pulse", "glow", "shake", "bounce", "shine"] as const;
export type CtaEffect = (typeof CTA_EFFECTS)[number];
export const CTA_EFFECT_LABELS: Record<CtaEffect, string> = { none: "None", pulse: "Pulse", glow: "Glow", shake: "Shake", bounce: "Bounce", shine: "Shine" };
export const CTA_BADGES = ["visa", "mastercard", "amex", "discover", "applepay", "googlepay", "paypal", "secure"] as const;
export type CtaBadge = (typeof CTA_BADGES)[number];
export const CTA_BADGE_LABELS: Record<CtaBadge, string> = {
  visa: "Visa",
  mastercard: "Mastercard",
  amex: "Amex",
  discover: "Discover",
  applepay: "Apple Pay",
  googlepay: "Google Pay",
  paypal: "PayPal",
  secure: "Secure checkout",
};
export const CTA_ALIGNS = ["center", "left"] as const;
export type CtaAlign = (typeof CTA_ALIGNS)[number];

export type CtaStyle = {
  box: { show: boolean; opacity: number; borderStyle: CtaBorderStyle; borderColor: string; borderWidth: number; radius: number };
  button: { fontSize: number; radius: number; width: "auto" | "full"; effect: CtaEffect };
  finePrint: string;
  badges: CtaBadge[];
  align: CtaAlign;
};

/** The look a new call-to-action starts with, and what a missing style field falls back to. */
export const CTA_STYLE_DEFAULT: CtaStyle = {
  box: { show: true, opacity: 100, borderStyle: "none", borderColor: "#c49a4e", borderWidth: 1, radius: 12 },
  button: { fontSize: 18, radius: 8, width: "auto", effect: "none" },
  finePrint: "",
  badges: [],
  align: "center",
};

/** A stored style (possibly partial, or null) with every field filled in. */
export function ctaStyleOf(style: { box?: Partial<CtaStyle["box"]>; button?: Partial<CtaStyle["button"]>; finePrint?: string; badges?: string[]; align?: string } | null | undefined): CtaStyle {
  const d = CTA_STYLE_DEFAULT;
  return {
    box: { ...d.box, ...(style?.box ?? {}) },
    button: { ...d.button, ...(style?.button ?? {}) },
    finePrint: style?.finePrint ?? d.finePrint,
    badges: (style?.badges ?? []).filter((b): b is CtaBadge => (CTA_BADGES as readonly string[]).includes(b)),
    align: style?.align === "left" ? "left" : "center",
  };
}

/** Kinds that show the box, card logos and small print (the others use only the button look). */
export const CTA_KIND_HAS_BOX: Record<CtaKind, boolean> = { BUTTON: true, POPUP: true, BANNER: false, PINNED: false, HIGHLIGHT: false };

export const CTA_TRIGGERS = ["MANUAL", "AT_MINUTE", "AT_TIME", "WATCHED_MINUTES"] as const;
export type CtaTrigger = (typeof CTA_TRIGGERS)[number];
export const CTA_TRIGGER_LABELS: Record<CtaTrigger, string> = {
  MANUAL: "By hand",
  AT_MINUTE: "Minutes into the show",
  AT_TIME: "At a clock time",
  WATCHED_MINUTES: "After a viewer watched N minutes",
};

export const VIDEO_SOURCES = ["IVS", "EMBED"] as const;
export type VideoSource = (typeof VIDEO_SOURCES)[number];
export const VIDEO_SOURCE_LABELS: Record<VideoSource, string> = { IVS: "Our stream (Amazon IVS)", EMBED: "YouTube, Vimeo or Wistia link" };
export const VIDEO_WIDTH = { min: 480, max: 1920, fallback: 960 } as const;

export const GATE_STYLES = ["PAGE", "OVERLAY"] as const;
export type GateStyle = (typeof GATE_STYLES)[number];
export const GATE_STYLE_LABELS: Record<GateStyle, string> = {
  PAGE: "A sign-up page before the room",
  OVERLAY: "The room blurred, with the sign-up as a pop-up over it",
};

export const QUESTION_STATUSES = ["NEW", "ANSWERED", "ARCHIVED"] as const;
export type QuestionStatus = (typeof QUESTION_STATUSES)[number];

// Theme ---------------------------------------------------------------------------------------

export type ThemeFieldKind = "image" | "size" | "color" | "font" | "text";
export type ThemeField = { key: string; label: string; kind: ThemeFieldKind; help?: string; fallback: string; min?: number; max?: number };

/** Logo height in the room's header, in pixels (Webinar Rooms accepts 24–160, default 56). */
export const LOGO_HEIGHT = { min: 24, max: 160, fallback: 56 } as const;

/** Every editable part of a room's look, with the Webinar Rooms default. */
export const THEME_FIELDS: readonly ThemeField[] = [
  { key: "logoUrl", label: "Logo for dark backgrounds", kind: "image", fallback: "" },
  { key: "logoLightUrl", label: "Logo for light backgrounds", kind: "image", fallback: "" },
  { key: "iconUrl", label: "Square icon", kind: "image", help: "Browser tab icon and small mark.", fallback: "" },
  {
    key: "logoHeight",
    label: "Logo size",
    kind: "size",
    help: `How tall the logo is in the room's header, in pixels (${LOGO_HEIGHT.min} to ${LOGO_HEIGHT.max}).`,
    fallback: String(LOGO_HEIGHT.fallback),
    min: LOGO_HEIGHT.min,
    max: LOGO_HEIGHT.max,
  },
  { key: "colorPrimary", label: "Main background", kind: "color", fallback: "#10213a" },
  { key: "colorPanel", label: "Cards and sidebars", kind: "color", fallback: "#18304f" },
  { key: "colorDeep", label: "Page behind the stage", kind: "color", fallback: "#0b1729" },
  { key: "colorAccent", label: "Buttons and labels", kind: "color", fallback: "#c49a4e" },
  { key: "colorAccentOnLight", label: "Accent on light sections", kind: "color", fallback: "#8a6a2e" },
  { key: "colorSurface", label: "Light sections", kind: "color", fallback: "#f3ede1" },
  { key: "colorText", label: "Text on dark", kind: "color", fallback: "#f3ede1" },
  { key: "colorTextMuted", label: "Muted text on dark", kind: "color", fallback: "#c9d1dc" },
  { key: "colorInk", label: "Text on light", kind: "color", fallback: "#10213a" },
  { key: "colorLive", label: "LIVE badge", kind: "color", fallback: "#b3261e" },
  { key: "fontDisplay", label: "Display font (headlines)", kind: "font", help: "A Google Fonts family name.", fallback: "Oswald" },
  { key: "fontEditorial", label: "Editorial font (titles)", kind: "font", fallback: "Bodoni Moda" },
  { key: "fontBody", label: "Body font", kind: "font", fallback: "Inter" },
  { key: "disclosure", label: "Disclosure", kind: "text", help: "Compliance text in every room's footer.", fallback: "" },
];

export type ThemeValues = Record<string, string>;

const FONT = /^[A-Za-z0-9 ]{2,60}$/;

export function normalizeColor(input: string | null | undefined): string | null {
  const raw = String(input ?? "").trim().replace(/^#/, "").toLowerCase();
  if (/^[0-9a-f]{6}$/.test(raw)) return `#${raw}`;
  if (/^[0-9a-f]{3}$/.test(raw)) return `#${raw.split("").map((c) => c + c).join("")}`;
  return null;
}

function cleanFont(input: string | null | undefined): string | null {
  // Branding fonts are sometimes CSS stacks ("Inter, sans-serif"): keep the first family.
  const first = String(input ?? "").split(",")[0]!.trim().replace(/^['"]|['"]$/g, "");
  return FONT.test(first) ? first : null;
}

/** Light or dark, by relative luminance (WCAG). */
export function isDark(hex: string): boolean {
  const n = Number.parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b <= 0.4;
}

/** Mix a color toward white (amount > 0) or black (amount < 0). */
export function shade(hex: string, amount: number): string {
  const n = Number.parseInt(hex.slice(1), 16);
  const target = amount > 0 ? 255 : 0;
  const t = Math.min(1, Math.abs(amount));
  const mix = (c: number) => Math.round(c + (target - c) * t);
  const parts = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(mix);
  return `#${parts.map((c) => c.toString(16).padStart(2, "0")).join("")}`;
}

export type BrandBrandingInput = {
  primaryColor?: string | null;
  accentColor?: string | null;
  textColor?: string | null;
  backgroundColor?: string | null;
  headingFont?: string | null;
  bodyFont?: string | null;
  footerText?: string | null;
};

/**
 * A room theme built from the brand's branding (Settings → Brands → Brand defaults), falling back
 * to the organization's main color, then to the Webinar Rooms defaults. Logos are the public
 * links PubCommand serves for the brand (only when the brand has them).
 */
export function themeFromBranding(input: {
  brand: BrandBrandingInput | null;
  orgPrimaryColor?: string | null;
  logos?: { dark?: string | null; light?: string | null };
}): ThemeValues {
  const out: ThemeValues = Object.fromEntries(THEME_FIELDS.map((f) => [f.key, f.fallback]));
  const b = input.brand ?? {};
  const primary = normalizeColor(b.primaryColor) ?? normalizeColor(input.orgPrimaryColor);
  if (primary) {
    // The stage is dark: a light brand color becomes the accent instead of the background.
    if (isDark(primary)) {
      out.colorPrimary = primary;
      out.colorPanel = shade(primary, 0.1);
      out.colorDeep = shade(primary, -0.35);
      out.colorInk = primary;
    } else {
      out.colorAccent = primary;
      out.colorAccentOnLight = shade(primary, -0.3);
    }
  }
  const accent = normalizeColor(b.accentColor);
  if (accent) {
    out.colorAccent = accent;
    out.colorAccentOnLight = isDark(accent) ? accent : shade(accent, -0.3);
  }
  const background = normalizeColor(b.backgroundColor);
  if (background && !isDark(background)) out.colorSurface = background;
  const text = normalizeColor(b.textColor);
  if (text && isDark(text)) out.colorInk = text;
  const heading = cleanFont(b.headingFont);
  if (heading) {
    out.fontDisplay = heading;
    out.fontEditorial = heading;
  }
  const body = cleanFont(b.bodyFont);
  if (body) out.fontBody = body;
  const footer = String(b.footerText ?? "").trim();
  if (footer) out.disclosure = footer.slice(0, 5000);
  if (input.logos?.dark) out.logoUrl = input.logos.dark;
  if (input.logos?.light) out.logoLightUrl = input.logos.light;
  return out;
}

type FormLike = { get(key: string): unknown; getAll?(key: string): unknown[] };

function str(form: FormLike, key: string, max = 2000): string {
  const v = form.get(key);
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

function strings(form: FormLike, key: string): string[] {
  const all = form.getAll ? form.getAll(key) : [form.get(key)];
  return [...new Set(all.filter((v): v is string => typeof v === "string").map((v) => v.trim()).filter(Boolean))];
}

export type Parsed<T> = { ok: true; values: T } | { ok: false; error: string };

const IMAGE = (v: string) => v === "" || /^https:\/\//i.test(v) || /^\/[\w./-]+$/.test(v);
const HTTPS = (v: string) => v === "" || /^https:\/\/[^\s]+$/i.test(v);

/** The theme editor form → a theme patch for the admin API. Every field is sent. */
export function parseThemeForm(form: FormLike): Parsed<ThemeValues & { name: string }> {
  const name = str(form, "name", 120);
  if (!name) return { ok: false, error: "Give the theme a name." };
  const values: ThemeValues & { name: string } = { name };
  for (const field of THEME_FIELDS) {
    const raw = str(form, field.key, field.kind === "text" ? 5000 : 2000);
    if (field.kind === "color") {
      const color = normalizeColor(raw);
      if (!color) return { ok: false, error: `${field.label}: use a color like #1d4ed8.` };
      values[field.key] = color;
    } else if (field.kind === "font") {
      const font = cleanFont(raw);
      if (!font) return { ok: false, error: `${field.label}: use a Google Fonts family name, like Inter.` };
      values[field.key] = font;
    } else if (field.kind === "size") {
      const n = Number(raw);
      const [min, max] = [field.min ?? 0, field.max ?? Number.MAX_SAFE_INTEGER];
      if (!/^\d+$/.test(raw) || n < min || n > max) return { ok: false, error: `${field.label}: use a whole number from ${min} to ${max}.` };
      values[field.key] = String(n);
    } else if (field.kind === "image") {
      if (!IMAGE(raw)) return { ok: false, error: `${field.label}: use an https:// link.` };
      values[field.key] = raw;
    } else values[field.key] = raw;
  }
  return { ok: true, values };
}

/** Image fields go to the API as null when empty; sizes go as whole numbers. */
export function themeApiBody(values: ThemeValues): Record<string, string | number | null> {
  const out: Record<string, string | number | null> = {};
  for (const [key, value] of Object.entries(values)) {
    const field = THEME_FIELDS.find((f) => f.key === key);
    if (field?.kind === "size") out[key] = Number(value);
    else out[key] = field?.kind === "image" && value === "" ? null : value;
  }
  return out;
}

// Rooms ----------------------------------------------------------------------------------------

export const SLUG = /^[a-z0-9-]{2,80}$/;

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\w\s-]/g, "")
    .replace(/[\s_]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80);
}

export type RoomFormValues = {
  title: string;
  slug: string;
  subtitle: string;
  hostName: string;
  streamId: string | null;
  sidebar: Sidebar;
  gate: Gate;
  accessPublicationIds: string[];
  signupPublicationIds: string[];
  startsAt: string | null;
  recordingUrl: string | null;
  recordingSeconds: number | null;
  evergreenEveryMinutes: number | null;
  videoSource: VideoSource;
  embedUrl: string | null;
  videoWidth: number;
  gateStyle: GateStyle;
  gateHeadline: string;
  gateText: string;
  gateButton: string;
  questionsEnabled: boolean;
  offlineMessage: string;
};

/**
 * Only YouTube, Vimeo and Wistia links over https (Webinar Rooms checks the exact link too).
 * Returns the provider, or null.
 */
export function embedProvider(link: string): "youtube" | "vimeo" | "wistia" | null {
  let u: URL;
  try {
    u = new URL(link.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:") return null;
  // The same hosts and video-id checks as Webinar Rooms (src/lib/embed.ts), so a bad link is caught here.
  const host = u.hostname.toLowerCase().replace(/^www\.|^m\./, "");
  const parts = u.pathname.split("/").filter(Boolean);
  const idOk = (id: string | null | undefined) => !!id && /^[\w-]{4,64}$/.test(id);
  if (host === "youtube.com" || host === "youtube-nocookie.com" || host === "youtu.be") {
    const id = host === "youtu.be" ? parts[0] : parts[0] === "watch" ? u.searchParams.get("v") : ["live", "embed", "shorts"].includes(parts[0] ?? "") ? parts[1] : null;
    return idOk(id) ? "youtube" : null;
  }
  if (host === "vimeo.com" || host === "player.vimeo.com") {
    if (parts[0] === "event") return /^\d+$/.test(parts[1] ?? "") ? "vimeo" : null;
    const id = host === "player.vimeo.com" && parts[0] === "video" ? parts[1] : parts[0];
    return /^\d+$/.test(id ?? "") ? "vimeo" : null;
  }
  if (host === "wistia.com" || host.endsWith(".wistia.com") || host === "fast.wistia.net" || host === "fast.wistia.com") {
    const i = parts.findIndex((p) => p === "medias" || p === "iframe");
    return idOk(i >= 0 ? parts[i + 1] : null) ? "wistia" : null;
  }
  return null;
}

/** "1:02:30", "45:10" or plain minutes ("45") → seconds; "" → null; anything else → NaN. */
export function parseDuration(input: string): number | null {
  const raw = input.trim();
  if (!raw) return null;
  if (/^\d{1,4}$/.test(raw)) return Number(raw) * 60;
  const m = /^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})$/.exec(raw);
  if (!m) return Number.NaN;
  const [h, min, sec] = [Number(m[1] ?? 0), Number(m[2]), Number(m[3])];
  // "75:00" (no hours) is fine; with hours, minutes stop at 59.
  if (sec > 59 || (m[1] !== undefined && min > 59)) return Number.NaN;
  return h * 3600 + min * 60 + sec;
}

/** Seconds → "1:02:30" or "45:10". */
export function formatDuration(seconds: number | null | undefined): string {
  if (seconds == null) return "";
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const pad = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}

/**
 * The room settings form. Only the brand's own streams and publications are accepted (a room can
 * only use its brand's streams; publications are linked by id). `toIso` turns the date-time field
 * (the organization's time zone) into an ISO time.
 */
export function parseRoomForm(
  form: FormLike,
  allowed: { streamIds: readonly string[]; paidPublicationIds: readonly string[]; freePublicationIds: readonly string[] },
  toIso: (local: string) => string | null,
): Parsed<RoomFormValues> {
  const title = str(form, "title", 200);
  if (!title) return { ok: false, error: "Give the room a title." };
  const slug = slugify(str(form, "slug", 80) || title);
  if (!SLUG.test(slug)) return { ok: false, error: "The link name needs at least two letters or numbers." };
  const streamId = str(form, "streamId", 64) || null;
  if (streamId && !allowed.streamIds.includes(streamId)) return { ok: false, error: "Pick one of this brand's streams." };
  const sidebar = str(form, "sidebar") as Sidebar;
  const gate = str(form, "gate") as Gate;
  if (!SIDEBARS.includes(sidebar)) return { ok: false, error: "Pick Chat or Q&A box." };
  if (!GATES.includes(gate)) return { ok: false, error: "Pick who may enter." };
  const access = strings(form, "accessPublicationIds");
  const signup = strings(form, "signupPublicationIds");
  if (access.some((id) => !allowed.paidPublicationIds.includes(id))) return { ok: false, error: "Members-only publications must be this brand's paid publications." };
  if (signup.some((id) => !allowed.freePublicationIds.includes(id))) return { ok: false, error: "Sign-up publications must be this brand's free publications." };
  const startsRaw = str(form, "startsAt", 40);
  const startsAt = startsRaw ? toIso(startsRaw) : null;
  if (startsRaw && !startsAt) return { ok: false, error: "Use a real start date and time." };
  const recordingUrl = str(form, "recordingUrl", 2000);
  if (!HTTPS(recordingUrl)) return { ok: false, error: "The recording must be an https:// link." };
  const recordingSeconds = parseDuration(str(form, "recordingLength", 20));
  if (recordingSeconds !== null && (!Number.isFinite(recordingSeconds) || recordingSeconds <= 0))
    return { ok: false, error: "Recording length: use h:mm:ss (like 1:02:30) or minutes." };
  let evergreenEveryMinutes: number | null = null;
  if (str(form, "evergreenRepeat") === "yes") {
    const every = Number(str(form, "evergreenEveryMinutes", 10));
    if (!Number.isInteger(every) || every < 5 || every > 1440) return { ok: false, error: "Repeat every: a whole number of minutes from 5 to 1440." };
    evergreenEveryMinutes = every;
  }
  const videoSource = (str(form, "videoSource") || "IVS") as VideoSource;
  if (!VIDEO_SOURCES.includes(videoSource)) return { ok: false, error: "Pick where the video comes from." };
  const embedUrl = str(form, "embedUrl", 500);
  if (embedUrl && !embedProvider(embedUrl)) return { ok: false, error: "The video link must be a YouTube, Vimeo or Wistia https:// link." };
  if (videoSource === "EMBED" && !embedUrl) return { ok: false, error: "Paste the YouTube, Vimeo or Wistia link." };
  const widthRaw = str(form, "videoWidth", 10);
  const videoWidth = widthRaw ? Number(widthRaw) : VIDEO_WIDTH.fallback;
  if (!Number.isInteger(videoWidth) || videoWidth < VIDEO_WIDTH.min || videoWidth > VIDEO_WIDTH.max)
    return { ok: false, error: `Video size: a whole number of pixels from ${VIDEO_WIDTH.min} to ${VIDEO_WIDTH.max}.` };
  const gateStyle = (str(form, "gateStyle") || "PAGE") as GateStyle;
  if (!GATE_STYLES.includes(gateStyle)) return { ok: false, error: "Pick how the entry screen looks." };
  return {
    ok: true,
    values: {
      title,
      slug,
      subtitle: str(form, "subtitle", 300),
      hostName: str(form, "hostName", 120),
      streamId,
      sidebar,
      gate,
      // Only the list that matches the gate is kept, so a room never carries a stale list.
      accessPublicationIds: gate === "MEMBERS" ? access : [],
      signupPublicationIds: gate === "SIGNUP" ? signup : [],
      startsAt,
      recordingUrl: recordingUrl || null,
      recordingSeconds,
      evergreenEveryMinutes,
      videoSource,
      embedUrl: embedUrl || null,
      videoWidth,
      gateStyle,
      gateHeadline: str(form, "gateHeadline", 120),
      gateText: str(form, "gateText", 600),
      gateButton: str(form, "gateButton", 40),
      questionsEnabled: form.get("questionsEnabled") === "on" || form.get("questionsEnabled") === "yes",
      offlineMessage: str(form, "offlineMessage", 500) || "The broadcast has not started yet.",
    },
  };
}

// Streams --------------------------------------------------------------------------------------

export type StreamFormValues = {
  name: string;
  publicationRef: string | null;
  ivsChannelArn: string | null;
  playbackUrl: string | null;
  ingestServer: string | null;
  chatRoomArn: string | null;
  modChatRoomArn: string | null;
};

const ARN = /^arn:aws:ivs(chat)?:[a-z0-9-]+:\d{12}:[\w/-]+$/;

export function parseStreamForm(form: FormLike, publicationIds: readonly string[]): Parsed<StreamFormValues> {
  const name = str(form, "name", 120);
  if (!name) return { ok: false, error: "Give the stream a name." };
  const publicationRef = str(form, "publicationRef", 64) || null;
  if (publicationRef && !publicationIds.includes(publicationRef)) return { ok: false, error: "Pick one of this brand's publications." };
  const playbackUrl = str(form, "playbackUrl", 2000);
  if (!HTTPS(playbackUrl)) return { ok: false, error: "The playback URL must be an https:// link." };
  const ingestServer = str(form, "ingestServer", 300);
  if (ingestServer && !/^rtmps:\/\//i.test(ingestServer)) return { ok: false, error: "The ingest server must start with rtmps://." };
  const arns: Record<string, string> = {};
  for (const key of ["ivsChannelArn", "chatRoomArn", "modChatRoomArn"]) {
    const value = str(form, key, 300);
    if (value && !ARN.test(value)) return { ok: false, error: "That does not look like an Amazon IVS ARN (arn:aws:ivs:…)." };
    arns[key] = value;
  }
  return {
    ok: true,
    values: {
      name,
      publicationRef,
      ivsChannelArn: arns.ivsChannelArn || null,
      playbackUrl: playbackUrl || null,
      ingestServer: ingestServer || null,
      chatRoomArn: arns.chatRoomArn || null,
      modChatRoomArn: arns.modChatRoomArn || null,
    },
  };
}

// Calls-to-action ------------------------------------------------------------------------------

export type CtaFormValues = {
  kind: CtaKind;
  name: string;
  headline: string;
  body: string;
  buttonText: string;
  buttonUrl: string;
  countdownEndsAt: string | null;
  trigger: CtaTrigger;
  triggerMinute: number | null;
  triggerAt: string | null;
  colorBg: string | null;
  colorText: string | null;
  colorButton: string | null;
  colorButtonText: string | null;
  /** The folder it is filed in; null = "No folder". Checked against the room's folders by the action. */
  folderId: string | null;
  style: CtaStyle;
};

/** An offer's own colors; null means the room theme's. Defaults are the theme fallbacks shown in the picker. */
export const CTA_COLOR_FIELDS = [
  { key: "colorBg", label: "Background", fallback: "#18304f" },
  { key: "colorText", label: "Text", fallback: "#f3ede1" },
  { key: "colorButton", label: "Button", fallback: "#c49a4e" },
  { key: "colorButtonText", label: "Button text", fallback: "#10213a" },
] as const;
export type CtaColorKey = (typeof CTA_COLOR_FIELDS)[number]["key"];

export function parseCtaForm(form: FormLike, toIso: (local: string) => string | null): Parsed<CtaFormValues> {
  const kind = str(form, "kind") as CtaKind;
  if (!CTA_KINDS.includes(kind)) return { ok: false, error: "Pick a kind of call-to-action." };
  const name = str(form, "name", 120);
  if (!name) return { ok: false, error: "Give it a name staff will recognize." };
  const trigger = (str(form, "trigger") || "MANUAL") as CtaTrigger;
  if (!CTA_TRIGGERS.includes(trigger)) return { ok: false, error: "Pick when it shows." };
  const buttonUrl = str(form, "buttonUrl", 2000);
  if (!HTTPS(buttonUrl)) return { ok: false, error: "The button link must be an https:// link." };
  const minuteRaw = str(form, "triggerMinute", 10);
  const minute = minuteRaw === "" ? null : Number(minuteRaw);
  if (minute !== null && (!Number.isInteger(minute) || minute < 0 || minute > 1440)) return { ok: false, error: "Minutes must be a whole number from 0 to 1440." };
  if ((trigger === "AT_MINUTE" || trigger === "WATCHED_MINUTES") && minute === null) return { ok: false, error: "Say after how many minutes it shows." };
  const atRaw = str(form, "triggerAt", 40);
  const triggerAt = atRaw ? toIso(atRaw) : null;
  if (trigger === "AT_TIME" && !triggerAt) return { ok: false, error: "Pick the time it shows." };
  const countdownRaw = str(form, "countdownEndsAt", 40);
  const countdownEndsAt = countdownRaw ? toIso(countdownRaw) : null;
  if (countdownRaw && !countdownEndsAt) return { ok: false, error: "Use a real countdown end time." };
  // Each color is either the theme's (the "own color" box unticked) or a #rrggbb.
  const colors = {} as Record<CtaColorKey, string | null>;
  for (const field of CTA_COLOR_FIELDS) {
    if (str(form, `${field.key}Own`) !== "on" && str(form, `${field.key}Own`) !== "yes") {
      colors[field.key] = null;
      continue;
    }
    const color = normalizeColor(str(form, field.key, 20));
    if (!color) return { ok: false, error: `${field.label} color: use a color like #1d4ed8.` };
    colors[field.key] = color;
  }
  const style = parseCtaStyle(form);
  if (!style.ok) return style;
  return {
    ok: true,
    values: {
      kind,
      name,
      headline: str(form, "headline", 200),
      body: str(form, "body", 1000),
      buttonText: str(form, "buttonText", 60),
      buttonUrl,
      countdownEndsAt,
      trigger,
      triggerMinute: trigger === "AT_MINUTE" || trigger === "WATCHED_MINUTES" ? minute : null,
      triggerAt: trigger === "AT_TIME" ? triggerAt : null,
      ...colors,
      folderId: str(form, "folderId", 64) || null,
      style: style.values,
    },
  };
}

/** A whole number from the form inside [min, max]; blank = the fallback. */
function wholeIn(form: FormLike, key: string, min: number, max: number, fallback: number, label: string): Parsed<number> {
  const raw = str(form, key, 10);
  if (raw === "") return { ok: true, values: fallback };
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) return { ok: false, error: `${label} must be a whole number from ${min} to ${max}.` };
  return { ok: true, values: n };
}

/** The button-look fields (`style*`) → a full CtaStyle. */
export function parseCtaStyle(form: FormLike): Parsed<CtaStyle> {
  const d = CTA_STYLE_DEFAULT;
  const opacity = wholeIn(form, "styleOpacity", 0, 100, d.box.opacity, "Background strength");
  if (!opacity.ok) return opacity;
  const borderWidth = wholeIn(form, "styleBorderWidth", 0, 8, d.box.borderWidth, "Border width");
  if (!borderWidth.ok) return borderWidth;
  const boxRadius = wholeIn(form, "styleBoxRadius", 0, 32, d.box.radius, "Box corners");
  if (!boxRadius.ok) return boxRadius;
  const fontSize = wholeIn(form, "styleFontSize", 12, 40, d.button.fontSize, "Button text size");
  if (!fontSize.ok) return fontSize;
  const buttonRadius = wholeIn(form, "styleButtonRadius", 0, 40, d.button.radius, "Button corners");
  if (!buttonRadius.ok) return buttonRadius;
  const borderStyle = (str(form, "styleBorder") || d.box.borderStyle) as CtaBorderStyle;
  if (!CTA_BORDER_STYLES.includes(borderStyle)) return { ok: false, error: "Pick a border style." };
  const borderColorRaw = str(form, "styleBorderColor", 20);
  const borderColor = borderColorRaw ? normalizeColor(borderColorRaw) : d.box.borderColor;
  if (!borderColor) return { ok: false, error: "Border color: use a color like #c49a4e." };
  const effect = (str(form, "styleEffect") || d.button.effect) as CtaEffect;
  if (!CTA_EFFECTS.includes(effect)) return { ok: false, error: "Pick a button effect." };
  const badges = strings(form, "styleBadges");
  const unknown = badges.find((b) => !(CTA_BADGES as readonly string[]).includes(b));
  if (unknown) return { ok: false, error: "Pick card logos from the list." };
  const align = str(form, "styleAlign") === "left" ? "left" : "center";
  return {
    ok: true,
    values: {
      box: {
        show: str(form, "styleBox") === "on",
        opacity: opacity.values,
        borderStyle,
        borderColor,
        borderWidth: borderWidth.values,
        radius: boxRadius.values,
      },
      button: { fontSize: fontSize.values, radius: buttonRadius.values, width: str(form, "styleFullWidth") === "on" ? "full" : "auto", effect },
      finePrint: str(form, "styleFinePrint", 300),
      badges: CTA_BADGES.filter((b) => badges.includes(b)),
      align,
    },
  };
}

/** A CSS rgba() for a #rrggbb at 0–100 strength (the box background's transparency). */
export function withOpacity(hex: string, opacity: number): string {
  const c = normalizeColor(hex) ?? "#000000";
  const n = parseInt(c.slice(1), 16);
  const a = Math.max(0, Math.min(100, opacity)) / 100;
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

// CTA folders ----------------------------------------------------------------------------------

export type CtaFolder = { id: string; name: string; sortOrder: number };

export function parseFolderForm(form: FormLike): Parsed<{ name: string; sortOrder?: number }> {
  const name = str(form, "name", 80);
  if (!name) return { ok: false, error: "Give the folder a name." };
  const order = str(form, "sortOrder", 6);
  if (order === "") return { ok: true, values: { name } };
  const n = Number(order);
  if (!Number.isInteger(n) || n < 0 || n > 9999) return { ok: false, error: "Order must be a whole number from 0 to 9999." };
  return { ok: true, values: { name, sortOrder: n } };
}

/** "all", "none" (no folder) or a folder id from the ?folder= filter; an unknown id falls back to "all". */
export function folderFilter(raw: string | undefined, folders: { id: string }[]): string {
  if (raw === "none") return "none";
  return raw && folders.some((f) => f.id === raw) ? raw : "all";
}

/**
 * CTAs grouped by folder, folders in their order then "No folder" last, empty groups dropped
 * unless it is a real folder (so a new folder shows up). `filter` is from folderFilter().
 */
export function ctaGroups<T extends { folderId?: string | null; sortOrder: number }>(
  ctas: T[],
  folders: CtaFolder[],
  filter = "all",
): { folder: CtaFolder | null; ctas: T[] }[] {
  const known = new Set(folders.map((f) => f.id));
  const sorted = [...ctas].sort((a, b) => a.sortOrder - b.sortOrder);
  const groups = [...folders]
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
    .map((folder) => ({ folder: folder as CtaFolder | null, ctas: sorted.filter((c) => c.folderId === folder.id) }));
  groups.push({ folder: null, ctas: sorted.filter((c) => !c.folderId || !known.has(c.folderId)) });
  return groups.filter((g) => (filter === "all" ? g.folder !== null || g.ctas.length > 0 : filter === "none" ? g.folder === null : g.folder?.id === filter));
}

export function ctaWhen(cta: { trigger: string; triggerMinute: number | null; triggerAt: string | null }): string {
  if (cta.trigger === "AT_MINUTE") return `${cta.triggerMinute ?? 0} min into the show`;
  if (cta.trigger === "WATCHED_MINUTES") return `after ${cta.triggerMinute ?? 0} min watched`;
  if (cta.trigger === "AT_TIME") return cta.triggerAt ? `at ${cta.triggerAt}` : "at a set time";
  return "by hand";
}

/** Whether a CTA is on screen for viewers right now (from the staff side's point of view). */
export function ctaOnAir(cta: { trigger: string; showing: boolean; hidden: boolean }): boolean {
  return cta.trigger === "MANUAL" ? cta.showing : !cta.hidden;
}

// Chat -----------------------------------------------------------------------------------------

export type ChannelFormValues = { name: string; staffOnly: boolean; sortOrder: number };

export function parseChannelForm(form: FormLike): Parsed<ChannelFormValues> {
  const name = str(form, "name", 60);
  if (!name) return { ok: false, error: "Give the channel a name." };
  const orderRaw = str(form, "sortOrder", 6);
  const sortOrder = orderRaw === "" ? 0 : Number(orderRaw);
  if (!Number.isInteger(sortOrder) || Math.abs(sortOrder) > 9999) return { ok: false, error: "Order: a whole number." };
  const staff = str(form, "staffOnly");
  return { ok: true, values: { name, staffOnly: staff === "on" || staff === "yes", sortOrder } };
}

export type HostPost = { channelId: string; body: string; name: string };

export function parseHostPost(form: FormLike, channelIds: readonly string[]): Parsed<HostPost> {
  const channelId = str(form, "channelId", 64);
  if (!channelIds.includes(channelId)) return { ok: false, error: "Pick one of this room's channels." };
  const body = str(form, "body", 500);
  if (!body) return { ok: false, error: "Type a message." };
  return { ok: true, values: { channelId, body, name: str(form, "name", 60) || "Host" } };
}

export type ScriptLine = { atSecond: number; name: string; body: string };
export const SCRIPT_MAX_LINES = 2000;

/** A time in the recording: "75" (seconds), "1:15" or "1:01:15". */
function scriptTime(raw: string): number | null {
  const t = raw.trim();
  if (/^\d{1,5}$/.test(t)) return Number(t);
  const m = /^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})$/.exec(t);
  if (!m || Number(m[3]) > 59 || (m[1] !== undefined && Number(m[2]) > 59)) return null;
  return Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

/**
 * The evergreen chat script editor: one message per line, "time, name, message" (CSV pasted from a
 * spreadsheet works too: tabs or commas; the message may itself contain commas; quotes are removed).
 * Blank lines and a header row ("time, name, message") are skipped. Sorted by time.
 */
export function parseScript(input: string): Parsed<ScriptLine[]> {
  const lines = input.replace(/\r\n?/g, "\n").split("\n");
  const out: ScriptLine[] = [];
  // Only a quoted CSV field has its quotes removed and "" turned into ".
  const unquote = (v: string) => {
    const t = v.trim();
    return /^".*"$/s.test(t) && t.length >= 2 ? t.slice(1, -1).replace(/""/g, '"').trim() : t;
  };
  for (const [index, line] of lines.entries()) {
    if (!line.trim()) continue;
    const sep = line.includes("\t") ? "\t" : ",";
    const first = line.indexOf(sep);
    const second = first < 0 ? -1 : line.indexOf(sep, first + 1);
    if (first < 0 || second < 0) return { ok: false, error: `Line ${index + 1}: use time, name, message.` };
    const [timeRaw, nameRaw, bodyRaw] = [line.slice(0, first), line.slice(first + 1, second), line.slice(second + 1)];
    if (out.length === 0 && /^\s*"?(time|at|seconds?)"?\s*$/i.test(timeRaw)) continue;
    const atSecond = scriptTime(unquote(timeRaw));
    if (atSecond === null || atSecond > 24 * 3600) return { ok: false, error: `Line ${index + 1}: the time must be seconds or m:ss (like 1:15).` };
    const name = unquote(nameRaw).slice(0, 60);
    const body = unquote(bodyRaw).slice(0, 500);
    if (!name || !body) return { ok: false, error: `Line ${index + 1}: needs a name and a message.` };
    out.push({ atSecond, name, body });
    if (out.length > SCRIPT_MAX_LINES) return { ok: false, error: `A script can have up to ${SCRIPT_MAX_LINES} messages.` };
  }
  return { ok: true, values: out.sort((a, b) => a.atSecond - b.atSecond) };
}

/** The script back into the editor's text: "m:ss, name, message" per line. */
export function formatScript(lines: readonly ScriptLine[]): string {
  // A message that starts and ends with a quote is quoted so the editor keeps it as typed.
  const field = (v: string) => (/^\s*".*"\s*$/s.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return lines.map((l) => `${formatDuration(l.atSecond)}, ${l.name.replace(/[,\t\n]/g, " ")}, ${field(l.body.replace(/\n/g, " "))}`).join("\n");
}

// Uploads --------------------------------------------------------------------------------------

/** Files staff upload for rooms: branding images and evergreen recordings. Served by PubCommand. */
export const ROOM_FILE_TYPES = {
  png: { mime: "image/png", kind: "image" },
  jpg: { mime: "image/jpeg", kind: "image" },
  webp: { mime: "image/webp", kind: "image" },
  gif: { mime: "image/gif", kind: "image" },
  svg: { mime: "image/svg+xml", kind: "image" },
  mp4: { mime: "video/mp4", kind: "video" },
} as const;
export type RoomFileExt = keyof typeof ROOM_FILE_TYPES;
/** Images up to 5 MB; recordings up to 55 MB (under the 60 MB upload limit). Larger recordings: paste an https link. */
export const ROOM_FILE_MAX_BYTES = { image: 5 * 1024 * 1024, video: 55 * 1024 * 1024 } as const;
export const ROOM_FILE_NAME = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|webp|gif|svg|mp4)$/;

/**
 * What kind of file this really is, from its first bytes (never trusting the name or the browser's type).
 * Returns the extension to store it under, or null when it is not an allowed type.
 */
export function sniffRoomFile(bytes: Uint8Array): RoomFileExt | null {
  const at = (i: number, ...b: number[]) => b.every((v, k) => bytes[i + k] === v);
  if (at(0, 0x89, 0x50, 0x4e, 0x47)) return "png";
  if (at(0, 0xff, 0xd8, 0xff)) return "jpg";
  if (at(0, 0x47, 0x49, 0x46, 0x38)) return "gif";
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "webp";
  if (at(4, 0x66, 0x74, 0x79, 0x70)) {
    // ISO media "ftyp" box: only MP4 video brands (not MOV, HEIC, 3GP or M4A audio).
    const brand = new TextDecoder().decode(bytes.subarray(8, 12));
    return ["isom", "iso2", "iso4", "iso5", "iso6", "mp41", "mp42", "avc1", "M4V ", "dash"].includes(brand) ? "mp4" : null;
  }
  const head = new TextDecoder().decode(bytes.subarray(0, 2048)).trimStart().toLowerCase();
  // An SVG may begin with an XML declaration, comments or a DOCTYPE before <svg.
  const rest = head.replace(/^(<\?xml[\s\S]*?\?>|<!--[\s\S]*?-->|<!doctype[^>]*>|\s+)*/, "");
  if (rest.startsWith("<svg")) return "svg";
  return null;
}

// Links ----------------------------------------------------------------------------------------

export function roomUrl(base: string, slug: string): string {
  return `${base.replace(/\/+$/, "")}/r/${encodeURIComponent(slug)}`;
}


// Stats ----------------------------------------------------------------------------------------

/** 0.1234 → "12.3%". */
export function percent(rate: number): string {
  if (!Number.isFinite(rate) || rate <= 0) return "0%";
  return `${Math.round(rate * 1000) / 10}%`;
}

/** Share of a whole, as a percent string ("0%" when the whole is 0). */
export function shareOf(part: number, whole: number): string {
  return whole > 0 ? percent(part / whole) : "0%";
}

/**
 * Joins per hour for the last 48 hours, with the empty hours filled in (Webinar Rooms sends only
 * hours that had joins). Hours are UTC ISO starts.
 */
export function fillJoinHours(rows: readonly { hour: string; joins: number }[], now = Date.now(), hours = 48): { hour: string; joins: number }[] {
  const byHour = new Map(rows.map((r) => [new Date(r.hour).getTime(), r.joins]));
  const end = Math.floor(now / 3_600_000) * 3_600_000;
  return Array.from({ length: hours }, (_, i) => {
    const t = end - (hours - 1 - i) * 3_600_000;
    return { hour: new Date(t).toISOString(), joins: byHour.get(t) ?? 0 };
  });
}
