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
  LIVE_ONLY: "The live video and offers, no chat. Questions go in a box under the video.",
  LIVE_CHAT: "The live video with chat or the Q&A box beside it.",
  EVERGREEN: "A recording that plays like a live show, with a scripted chat.",
  COMMUNITY: "Chat channels only, no video.",
};
/** One plain line at the top of Settings: what this mode plays (and what it ignores). */
export const MODE_PLAYS: Record<RoomMode, string> = {
  LIVE_CHAT: "Plays the live video (our stream or a YouTube, Vimeo or Wistia link) while the room is live, with chat or the Q&A box beside it. The recording is used only in Evergreen.",
  LIVE_ONLY: "Plays the live video (our stream or a YouTube, Vimeo or Wistia link) while the room is live, with no chat; viewers' questions go in a box under the video. The recording is used only in Evergreen.",
  EVERGREEN: "Plays the recording below on its schedule. YouTube, Vimeo or Wistia links and the live stream are used only in Live modes.",
  COMMUNITY: "No video: chat channels only (Chat tab). Video settings are kept for when you switch to another mode.",
};
/** Modes that play the live video (stream or link). */
export const MODE_HAS_LIVE_VIDEO: Record<RoomMode, boolean> = { LIVE_ONLY: true, LIVE_CHAT: true, EVERGREEN: false, COMMUNITY: false };

/** Why switching to `mode` would show no video yet (null = ready). Shown before the switch is confirmed. */
export function modeVideoGap(
  room: { streamId: string | null; videoSource?: VideoSource; embedUrl?: string | null; recordingUrl?: string | null },
  mode: RoomMode,
): string | null {
  if (MODE_HAS_LIVE_VIDEO[mode]) {
    if ((room.videoSource ?? "IVS") === "EMBED") return room.embedUrl ? null : "No YouTube, Vimeo or Wistia link is set (Settings → Live video).";
    return room.streamId ? null : "No stream is picked (Settings → Live video). Viewers would see the off-air screen.";
  }
  if (mode === "EVERGREEN") return room.recordingUrl ? null : "No recording is set (Settings → Recording). Viewers would see the off-air screen.";
  return null;
}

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
/** In an evergreen room the chat is pre-loaded (replayed at its times). */
export function sidebarLabel(mode: RoomMode, sidebar: Sidebar): string {
  return mode === "EVERGREEN" && sidebar === "CHAT" ? "Pre-loaded chat" : SIDEBAR_LABELS[sidebar];
}

export const GATES = ["OPEN", "WATCH", "SIGNUP", "MEMBERS"] as const;
export type Gate = (typeof GATES)[number];
export const GATE_LABELS: Record<Gate, string> = {
  OPEN: "Open",
  WATCH: "Watch first",
  SIGNUP: "Free sign-up",
  MEMBERS: "Members only",
};
/** The Entry tab's "Who gets in" cards. */
export const GATE_HELP: Record<Gate, string> = {
  OPEN: "Anyone with the link. Guests type a name to chat.",
  WATCH: "Anyone watches. A \"Join the conversation\" box in the chat asks for name and email (just email in Live only rooms).",
  SIGNUP: "A free sign-up page first (name and email).",
  MEMBERS: "Paying members of the brand's publications only.",
};

export const CTA_KINDS = ["BUTTON", "BANNER", "POPUP", "PINNED", "HIGHLIGHT"] as const;
export type CtaKind = (typeof CTA_KINDS)[number];
export const CTA_KIND_LABELS: Record<CtaKind, string> = { BUTTON: "Button", BANNER: "Banner", POPUP: "Pop-up", PINNED: "Pinned note", HIGHLIGHT: "Highlight" };
/** Where each kind appears for viewers (the kind cards' second line). */
export const CTA_KIND_HELP: Record<CtaKind, string> = {
  BUTTON: "Below the video",
  BANNER: "Bar across the top",
  POPUP: "Card over the video",
  PINNED: "Top of chat",
  HIGHLIGHT: "Note on the video",
};

// The look of a call-to-action (Webinar Rooms `style`). Each kind uses only some of it: CTA_KIND_FIELDS.
export const CTA_BORDER_STYLES = ["none", "solid", "dashed", "dotted", "double"] as const;
export type CtaBorderStyle = (typeof CTA_BORDER_STYLES)[number];
export const CTA_BORDER_LABELS: Record<CtaBorderStyle, string> = { none: "None", solid: "Solid", dashed: "Dashed", dotted: "Dotted", double: "Double" };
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
export const CTA_IMAGE_POSITIONS = ["top", "left", "right"] as const;
export type CtaImagePosition = (typeof CTA_IMAGE_POSITIONS)[number];
export const CTA_IMAGE_POSITION_LABELS: Record<CtaImagePosition, string> = { top: "Above the headline", left: "On the left of everything else", right: "On the right of everything else" };
/** Where a countdown timer can go, per kind (the first is the default). */
export const CTA_COUNTDOWN_POSITIONS = {
  BUTTON: [
    ["top", "At the top (default)"],
    ["above", "Just above the button"],
    ["below", "Just below the button"],
  ],
  POPUP: [
    ["top", "At the top (default)"],
    ["above", "Just above the button"],
    ["below", "Just below the button"],
  ],
  BANNER: [
    ["top", "At the top, a thin strip over the bar (default)"],
    ["left", "On the left of the bar"],
    ["button", "Next to the button"],
  ],
} as const satisfies Partial<Record<CtaKind, readonly (readonly [string, string])[]>>;
export type CtaCountdownPosition = "top" | "above" | "below" | "left" | "button";

/** The look as Webinar Rooms stores it: every part optional, only the parts the kind uses are sent. */
export type CtaStyle = {
  box?: { show?: boolean; opacity?: number; borderStyle?: CtaBorderStyle; borderColor?: string; borderWidth?: number; radius?: number };
  button?: { fontSize?: number; radius?: number; fullWidth?: boolean; effect?: CtaEffect };
  align?: "left" | "center";
  finePrint?: string;
  afterText?: string;
  badges?: CtaBadge[];
  image?: { url: string; position: CtaImagePosition } | null;
  closable?: boolean;
  countdown?: { label?: string; position?: CtaCountdownPosition; hideWhenDone?: boolean };
};

/** Which settings each kind has (the editor shows only these, and only these are saved). */
export type CtaKindFields = {
  button: boolean; // button (or Pinned link) text and link
  body: boolean; // text below / note
  buttonTextColor: boolean;
  buttonLook: boolean; // font size, corners, effect
  fullWidth: boolean;
  boxToggle: boolean; // "Put it in a box" (Pop-up is always boxed)
  opacity: boolean;
  border: boolean;
  center: boolean;
  finePrint: boolean;
  afterText: boolean;
  badges: boolean;
  image: boolean;
  closable: boolean;
  countdown: boolean;
};
const RICH = { button: true, body: true, buttonTextColor: true, buttonLook: true, fullWidth: true, opacity: true, border: true, center: true, finePrint: true, afterText: false, badges: true, image: true, countdown: true };
export const CTA_KIND_FIELDS: Record<CtaKind, CtaKindFields> = {
  BUTTON: { ...RICH, boxToggle: true, closable: false },
  POPUP: { ...RICH, boxToggle: false, closable: true },
  BANNER: { button: true, body: true, buttonTextColor: true, buttonLook: true, fullWidth: false, boxToggle: false, opacity: false, border: false, center: false, finePrint: false, afterText: false, badges: false, image: false, closable: false, countdown: true },
  PINNED: { button: true, body: true, buttonTextColor: false, buttonLook: false, fullWidth: false, boxToggle: false, opacity: false, border: false, center: false, finePrint: false, afterText: true, badges: false, image: false, closable: false, countdown: false },
  HIGHLIGHT: { button: false, body: false, buttonTextColor: false, buttonLook: false, fullWidth: false, boxToggle: false, opacity: true, border: false, center: false, finePrint: false, afterText: false, badges: false, image: false, closable: false, countdown: false },
};
/** The labels that change with the kind. */
export const CTA_KIND_WORDS: Record<CtaKind, { headline: string; body: string; button: string; link: string; colors: string; buttonTitle: string; buttonColor: string }> = {
  BUTTON: { headline: "Headline on top (optional)", body: "Subtext below (optional)", button: "Button text", link: "Button link", colors: "Box", buttonTitle: "Button", buttonColor: "Button color" },
  BANNER: { headline: "Headline", body: "Text (optional)", button: "Button text", link: "Button link", colors: "Colors", buttonTitle: "Button", buttonColor: "Button color" },
  POPUP: { headline: "Headline", body: "Text below (optional)", button: "Button text", link: "Button link", colors: "Box", buttonTitle: "Button", buttonColor: "Button color" },
  PINNED: { headline: "Headline (optional)", body: "Note", button: "Link text", link: "Link", colors: "Colors", buttonTitle: "Link", buttonColor: "Link color" },
  HIGHLIGHT: { headline: "Message", body: "", button: "", link: "", colors: "Colors", buttonTitle: "", buttonColor: "" },
};
/** Starting colors per kind (a new CTA, or a stored null color). */
export const CTA_KIND_COLORS: Record<CtaKind, { colorBg: string; colorText: string; colorButton: string; colorButtonText: string }> = {
  BUTTON: { colorBg: "#10213a", colorText: "#f3ede1", colorButton: "#c49a4e", colorButtonText: "#10213a" },
  POPUP: { colorBg: "#f3ede1", colorText: "#10213a", colorButton: "#10213a", colorButtonText: "#f3ede1" },
  BANNER: { colorBg: "#c49a4e", colorText: "#10213a", colorButton: "#10213a", colorButtonText: "#f3ede1" },
  PINNED: { colorBg: "#18304f", colorText: "#f3ede1", colorButton: "#c49a4e", colorButtonText: "#10213a" },
  HIGHLIGHT: { colorBg: "#10213a", colorText: "#f3ede1", colorButton: "#c49a4e", colorButtonText: "#10213a" },
};

/** Every look setting filled in (defaults for what is missing), for the editor and previews. */
export type CtaLook = {
  box: { show: boolean; opacity: number; borderStyle: CtaBorderStyle; borderColor: string; borderWidth: number; radius: number };
  button: { fontSize: number; radius: number; fullWidth: boolean; effect: CtaEffect };
  align: "left" | "center";
  finePrint: string;
  afterText: string;
  badges: CtaBadge[];
  image: { url: string; position: CtaImagePosition } | null;
  closable: boolean;
  countdown: { on: boolean; label: string; position: CtaCountdownPosition; hideWhenDone: boolean };
};

export function ctaLookOf(kind: CtaKind, style: CtaStyle | null | undefined, countdownEndsAt: string | null = null): CtaLook {
  const box = style?.box ?? {};
  const button = style?.button ?? {};
  const cd = style?.countdown ?? {};
  const positions = (CTA_COUNTDOWN_POSITIONS as Partial<Record<CtaKind, readonly (readonly [string, string])[]>>)[kind];
  const position = positions?.some(([v]) => v === cd.position) ? (cd.position as CtaCountdownPosition) : ((positions?.[0]?.[0] as CtaCountdownPosition | undefined) ?? "top");
  return {
    box: {
      show: kind === "POPUP" ? true : (box.show ?? kind === "BUTTON"),
      opacity: box.opacity ?? 100,
      borderStyle: box.borderStyle ?? "none",
      borderColor: box.borderColor ?? "#c49a4e",
      borderWidth: box.borderWidth ?? 2,
      radius: box.radius ?? 12,
    },
    button: { fontSize: button.fontSize ?? 18, radius: button.radius ?? 8, fullWidth: button.fullWidth ?? false, effect: button.effect ?? "none" },
    align: style?.align === "left" ? "left" : "center",
    finePrint: style?.finePrint ?? "",
    afterText: style?.afterText ?? "",
    badges: (style?.badges ?? []).filter((b): b is CtaBadge => (CTA_BADGES as readonly string[]).includes(b)),
    image: style?.image?.url ? { url: style.image.url, position: CTA_IMAGE_POSITIONS.includes(style.image.position) ? style.image.position : "top" } : null,
    closable: style?.closable ?? true,
    countdown: { on: Boolean(countdownEndsAt), label: cd.label ?? "Offer ends in", position, hideWhenDone: cd.hideWhenDone ?? true },
  };
}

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

export type ThemeFieldKind = "image" | "size" | "color" | "font" | "text" | "percent" | "toggle";
/** The editor's sections (Top bar is a separate, brand-wide form). */
export type ThemeGroup = "logo" | "colours" | "background" | "fonts" | "disclosure";
export type ThemeField = {
  key: string;
  label: string;
  kind: ThemeFieldKind;
  group: ThemeGroup;
  help?: string;
  fallback: string;
  min?: number;
  max?: number;
  /** Colours folded away under "Advanced colours". */
  advanced?: boolean;
  /** An image that may also be a typed https link (not only an upload). */
  link?: boolean;
};

/** Logo height in the room's header, in pixels (Webinar Rooms accepts 24–160, default 56). */
export const LOGO_HEIGHT = { min: 24, max: 160, fallback: 56 } as const;

/** How much of the page colour covers the background picture, in percent (Webinar Rooms: 0–95, default 70). */
export const BACKGROUND_OVERLAY = { min: 0, max: 95, fallback: 70 } as const;

/** Every editable part of a room's look, with the Webinar Rooms default. */
export const THEME_FIELDS: readonly ThemeField[] = [
  { key: "logoUrl", label: "Logo for dark backgrounds", kind: "image", group: "logo", fallback: "" },
  { key: "logoLightUrl", label: "Logo for light backgrounds", kind: "image", group: "logo", fallback: "" },
  { key: "iconUrl", label: "Square icon", kind: "image", group: "logo", help: "Browser tab icon and small mark.", fallback: "" },
  {
    key: "logoHeight",
    label: "Logo size",
    kind: "size",
    group: "logo",
    help: `How tall the logo is in the room's header, in pixels (${LOGO_HEIGHT.min} to ${LOGO_HEIGHT.max}).`,
    fallback: String(LOGO_HEIGHT.fallback),
    min: LOGO_HEIGHT.min,
    max: LOGO_HEIGHT.max,
  },
  { key: "colorPrimary", label: "Main background", kind: "color", group: "colours", fallback: "#10213a" },
  { key: "colorAccent", label: "Buttons and labels", kind: "color", group: "colours", fallback: "#c49a4e" },
  { key: "colorText", label: "Text on dark", kind: "color", group: "colours", fallback: "#f3ede1" },
  { key: "colorSurface", label: "Light sections", kind: "color", group: "colours", fallback: "#f3ede1" },
  { key: "colorPanel", label: "Cards and sidebars", kind: "color", group: "colours", advanced: true, fallback: "#18304f" },
  { key: "colorDeep", label: "Page behind the stage", kind: "color", group: "colours", advanced: true, fallback: "#0b1729" },
  { key: "colorAccentOnLight", label: "Accent on light sections", kind: "color", group: "colours", advanced: true, fallback: "#8a6a2e" },
  { key: "colorTextMuted", label: "Muted text on dark", kind: "color", group: "colours", advanced: true, fallback: "#c9d1dc" },
  { key: "colorInk", label: "Text on light", kind: "color", group: "colours", advanced: true, fallback: "#10213a" },
  { key: "colorLive", label: "LIVE badge", kind: "color", group: "colours", advanced: true, fallback: "#b3261e" },
  {
    key: "backgroundImageUrl",
    label: "Background picture",
    kind: "image",
    group: "background",
    link: true,
    help: "A picture behind the whole page. Paste an https:// link or upload one.",
    fallback: "",
  },
  {
    key: "backgroundOverlay",
    label: "Colour over the picture",
    kind: "percent",
    group: "background",
    help: "How much of the page colour covers the picture so text stays readable: 0 shows the picture as it is, 95 almost hides it.",
    fallback: String(BACKGROUND_OVERLAY.fallback),
    min: BACKGROUND_OVERLAY.min,
    max: BACKGROUND_OVERLAY.max,
  },
  { key: "backgroundFixed", label: "Keep the picture still while the page scrolls", kind: "toggle", group: "background", fallback: "true" },
  { key: "fontDisplay", label: "Display font (headlines)", kind: "font", group: "fonts", help: "A Google Fonts family name.", fallback: "Oswald" },
  { key: "fontEditorial", label: "Editorial font (titles)", kind: "font", group: "fonts", fallback: "Bodoni Moda" },
  { key: "fontBody", label: "Body font", kind: "font", group: "fonts", fallback: "Inter" },
  { key: "disclosure", label: "Disclosure", kind: "text", group: "disclosure", help: "Compliance text in every room's footer.", fallback: "" },
];

/** One-click colour sets for the editor's Colours section. Each sets every colour field. */
export const THEME_PRESETS: readonly { id: string; label: string; colors: Readonly<Record<string, string>> }[] = [
  {
    id: "navy-gold",
    label: "Navy and gold",
    colors: Object.fromEntries(THEME_FIELDS.filter((f) => f.kind === "color").map((f) => [f.key, f.fallback])),
  },
  {
    id: "light",
    label: "Light",
    colors: {
      colorPrimary: "#ffffff",
      colorAccent: "#1d4ed8",
      colorText: "#111827",
      colorSurface: "#f8fafc",
      colorPanel: "#f3f4f6",
      colorDeep: "#e5e7eb",
      colorAccentOnLight: "#1d4ed8",
      colorTextMuted: "#4b5563",
      colorInk: "#111827",
      colorLive: "#dc2626",
    },
  },
  {
    id: "dark",
    label: "Dark",
    colors: {
      colorPrimary: "#121212",
      colorAccent: "#3b82f6",
      colorText: "#f4f4f5",
      colorSurface: "#f4f4f5",
      colorPanel: "#1e1e1e",
      colorDeep: "#0a0a0a",
      colorAccentOnLight: "#1d4ed8",
      colorTextMuted: "#a1a1aa",
      colorInk: "#18181b",
      colorLive: "#ef4444",
    },
  },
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
    } else if (field.kind === "percent") {
      const n = Number(raw);
      const [min, max] = [field.min ?? 0, field.max ?? 100];
      if (!/^\d+$/.test(raw) || n < min || n > max) return { ok: false, error: `${field.label}: use a whole number from ${min} to ${max}.` };
      values[field.key] = String(n);
    } else if (field.kind === "toggle") {
      values[field.key] = raw === "on" || raw === "true" ? "true" : "false";
    } else if (field.kind === "image") {
      if (!IMAGE(raw)) return { ok: false, error: `${field.label}: use an https:// link.` };
      values[field.key] = raw;
    } else values[field.key] = raw;
  }
  return { ok: true, values };
}

/** Image fields go to the API as null when empty (that clears them); sizes and percents as whole numbers; toggles as true/false. */
export function themeApiBody(values: ThemeValues): Record<string, string | number | boolean | null> {
  const out: Record<string, string | number | boolean | null> = {};
  for (const [key, value] of Object.entries(values)) {
    const field = THEME_FIELDS.find((f) => f.key === key);
    if (field?.kind === "size" || field?.kind === "percent") out[key] = Number(value);
    else if (field?.kind === "toggle") out[key] = value === "true";
    else out[key] = field?.kind === "image" && value === "" ? null : value;
  }
  return out;
}

/** The longest disclosure the live preview sends (the preview link must stay short). */
const PREVIEW_DISCLOSURE_MAX = 1500;

/**
 * The editor's unsaved fields → the live preview's changes (Webinar Rooms /preview/theme?t=).
 * The preview drops ALL changes when any one is invalid, so only valid values are sent: a half-typed
 * colour or font is left out (the saved value shows) instead of blanking the preview. Images: a ticked
 * "Remove" or an emptied link sends null, a valid typed link is sent, an upload shows after saving.
 * A toggle is read only when the form says it holds one (`<key>Shown`): an unticked box sends nothing.
 */
export function themePreviewBody(form: FormLike): Record<string, string | number | boolean | null> {
  const out: Record<string, string | number | boolean | null> = {};
  const name = str(form, "name", 120);
  if (name) out.name = name;
  for (const field of THEME_FIELDS) {
    const rawValue = form.get(field.key);
    if (field.kind === "image") {
      if (str(form, `${field.key}Remove`) === "on") out[field.key] = null;
      else if (typeof rawValue === "string") {
        const v = rawValue.trim();
        if (v === "") out[field.key] = null;
        else if (IMAGE(v)) out[field.key] = v;
      }
      continue;
    }
    if (field.kind === "toggle") {
      if (typeof form.get(`${field.key}Shown`) === "string") out[field.key] = rawValue === "on" || rawValue === "true";
      continue;
    }
    if (typeof rawValue !== "string") continue;
    const raw = rawValue.trim();
    if (field.kind === "color") {
      const color = normalizeColor(raw);
      if (color) out[field.key] = color;
    } else if (field.kind === "font") {
      const font = cleanFont(raw);
      if (font) out[field.key] = font;
    } else if (field.kind === "size" || field.kind === "percent") {
      const n = Number(raw);
      if (/^\d+$/.test(raw) && n >= (field.min ?? 0) && n <= (field.max ?? Number.MAX_SAFE_INTEGER)) out[field.key] = n;
    } else if (field.kind === "text") out[field.key] = raw.slice(0, PREVIEW_DISCLOSURE_MAX);
  }
  return out;
}

/** UTF-8 text → base64url (no padding), in the browser and on the server. */
export function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** The live preview link: a sample room in a saved theme, with unsaved changes laid over it. */
export function themePreviewUrl(roomsOrigin: string, themeId: string, changes: Record<string, unknown>): string {
  const base = roomsAt(roomsOrigin, `/preview/theme?id=${encodeURIComponent(themeId)}`);
  return Object.keys(changes).length ? `${base}&t=${toBase64Url(JSON.stringify(changes))}` : base;
}

/** How many rooms use each theme (theme id → count). */
export function themeUsage(rooms: readonly { themeId?: string | null }[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const r of rooms) if (r.themeId) counts.set(r.themeId, (counts.get(r.themeId) ?? 0) + 1);
  return counts;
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
  videoSource: VideoSource;
  embedUrl: string | null;
  videoWidth: number;
  questionsEnabled: boolean;
  /** The question box heading and line under it ("" = the default heading / no line). Only when the form has the fields. */
  questionTitle?: string;
  questionText?: string;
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
export function parseRoomForm(form: FormLike, allowed: { streamIds: readonly string[]; currentSlug?: string | null }): Parsed<RoomFormValues> {
  const title = str(form, "title", 200);
  if (!title) return { ok: false, error: "Give the room a title." };
  const slug = slugify(str(form, "slug", 80) || title);
  // A room that already has its link name keeps it, even a reserved one (a production room is called "live").
  const slugError = slug === allowed.currentSlug ? null : roomSlugProblem(slug);
  if (slugError) return { ok: false, error: slugError };
  const streamId = str(form, "streamId", 64) || null;
  if (streamId && !allowed.streamIds.includes(streamId)) return { ok: false, error: "Pick one of this brand's streams." };
  const sidebar = str(form, "sidebar") as Sidebar;
  if (!SIDEBARS.includes(sidebar)) return { ok: false, error: "Pick Chat or Q&A box." };
  const videoSource = (str(form, "videoSource") || "IVS") as VideoSource;
  if (!VIDEO_SOURCES.includes(videoSource)) return { ok: false, error: "Pick where the video comes from." };
  const embedUrl = str(form, "embedUrl", 500);
  if (embedUrl && !embedProvider(embedUrl)) return { ok: false, error: "The video link must be a YouTube, Vimeo or Wistia https:// link." };
  if (videoSource === "EMBED" && !embedUrl) return { ok: false, error: "Paste the YouTube, Vimeo or Wistia link." };
  const widthRaw = str(form, "videoWidth", 10);
  const videoWidth = widthRaw ? Number(widthRaw) : VIDEO_WIDTH.fallback;
  if (!Number.isInteger(videoWidth) || videoWidth < VIDEO_WIDTH.min || videoWidth > VIDEO_WIDTH.max)
    return { ok: false, error: `Video size: a whole number of pixels from ${VIDEO_WIDTH.min} to ${VIDEO_WIDTH.max}.` };
  return {
    ok: true,
    values: {
      title,
      slug,
      subtitle: str(form, "subtitle", 300),
      hostName: str(form, "hostName", 120),
      streamId,
      sidebar,
      videoSource,
      embedUrl: embedUrl || null,
      videoWidth,
      questionsEnabled: form.get("questionsEnabled") === "on" || form.get("questionsEnabled") === "yes",
      // Sent as "" when cleared (Webinar Rooms then shows "Ask A Question!" and no line), never null.
      ...(typeof form.get("questionTitle") === "string" ? { questionTitle: str(form, "questionTitle", 80) } : {}),
      ...(typeof form.get("questionText") === "string" ? { questionText: str(form, "questionText", 300) } : {}),
      offlineMessage: str(form, "offlineMessage", 500) || "The broadcast has not started yet.",
    },
  };
}

// Entry: who gets in, the entry page and the sign-up card ----------------------------------------

/** The three layout cards → gateStyle + entry.style. */
export const ENTRY_LAYOUTS = ["page", "overlay", "quick"] as const;
export type EntryLayout = (typeof ENTRY_LAYOUTS)[number];
export const ENTRY_LAYOUT_LABELS: Record<EntryLayout, [string, string]> = {
  page: ["Event page", "A full page about the event, with the sign-up card."],
  overlay: ["Pop-up over the room", "The room blurred, with the sign-up card over it."],
  quick: ["Quick entry", "Just the card."],
};
export function entryLayoutOf(gateStyle: GateStyle | undefined, entry: EntrySettings | null | undefined): EntryLayout {
  if (gateStyle === "OVERLAY") return "overlay";
  return entry?.style === "quick" ? "quick" : "page";
}

export const ENTRY_FIELD_KEYS = ["firstName", "lastName", "phone", "question"] as const;
export type EntryFieldKey = (typeof ENTRY_FIELD_KEYS)[number];
export const ENTRY_FIELD_LABELS: Record<EntryFieldKey, string> = { firstName: "First name", lastName: "Last name", phone: "Phone", question: "A question for them" };
export const ENTRY_FIELD_STATES = ["required", "optional", "off"] as const;
export type EntryFieldState = (typeof ENTRY_FIELD_STATES)[number];
export const HERO_KINDS = ["offair", "image", "video", "none"] as const;
export type HeroKind = (typeof HERO_KINDS)[number];
export const HERO_LABELS: Record<HeroKind, string> = { offair: "The room's off-air picture", image: "A picture", video: "A video", none: "Nothing" };
export const AFTER_KINDS = ["thanks", "room", "url"] as const;
export type AfterKind = (typeof AFTER_KINDS)[number];
export const AFTER_LABELS: Record<AfterKind, string> = { thanks: "A thank-you screen", room: "Straight into the room", url: "Another page" };

/** The room's `entry` settings (every part optional in Webinar Rooms). */
export type EntrySettings = {
  style?: "page" | "quick";
  landingUrl?: string | null;
  eyebrow?: string;
  hero?: { kind: HeroKind; url?: string | null };
  learn?: string[];
  showWhen?: boolean;
  showHost?: boolean;
  hostTitle?: string;
  hostPhotoUrl?: string | null;
  showCount?: boolean;
  cardColor?: string | null;
  fields?: Partial<Record<EntryFieldKey, EntryFieldState>>;
  questionLabel?: string;
  smsConsent?: string;
  finePrint?: string;
  memberTab?: boolean;
  after?: { kind: AfterKind; url?: string | null; straightInMinutes?: number; calendarButtons?: boolean; headline?: string };
};

/** First name is asked for unless the room is Live only (where the join box takes just an email). */
export function entryFieldDefault(key: EntryFieldKey, mode: RoomMode): EntryFieldState {
  if (key === "firstName") return mode === "LIVE_ONLY" ? "off" : "required";
  return "off";
}

export type EntryValues = {
  gate: Gate;
  accessPublicationIds: string[];
  signupPublicationIds: string[];
  gateStyle: GateStyle;
  gateHeadline: string;
  gateText: string;
  gateButton: string;
  entry: EntrySettings;
};

/** Webinar Rooms takes `entry` whole and refuses null inside it: leave empty parts out. */
export function entryApiBody(entry: EntrySettings): EntrySettings {
  const clean = (o: Record<string, unknown>): Record<string, unknown> =>
    Object.fromEntries(
      Object.entries(o)
        .filter(([, v]) => v !== null && v !== undefined)
        .map(([k, v]) => [k, v && typeof v === "object" && !Array.isArray(v) ? clean(v as Record<string, unknown>) : v]),
    );
  return clean(entry as Record<string, unknown>) as EntrySettings;
}

/** The stored room the Entry tab saves over (for Open and Watch first, which change only the gate and fine print). */
export type StoredEntry = {
  gateStyle?: GateStyle;
  gateHeadline?: string;
  gateText?: string;
  gateButton?: string;
  accessPublicationIds: string[];
  signupPublicationIds: string[];
  entry?: EntrySettings | null;
};

/**
 * The Entry tab form. `uploads` = the hero file and host photo already stored or just uploaded
 * (the action handles files). Open and Watch first rooms need no sign-up: only the gate and the
 * fine print are read, and the stored sign-up page (publication ticks included) is kept as it
 * was, so switching back restores it.
 */
export function parseEntryForm(
  form: FormLike,
  allowed: { paidPublicationIds: readonly string[]; freePublicationIds: readonly string[] },
  uploads: { heroUrl: string | null; hostPhotoUrl: string | null },
  stored?: StoredEntry,
): Parsed<EntryValues> {
  const gate = str(form, "gate") as Gate;
  if (!GATES.includes(gate)) return { ok: false, error: "Pick who gets in." };
  if ((gate === "OPEN" || gate === "WATCH") && stored) {
    return {
      ok: true,
      values: {
        gate,
        accessPublicationIds: stored.accessPublicationIds,
        signupPublicationIds: stored.signupPublicationIds,
        gateStyle: stored.gateStyle ?? "PAGE",
        gateHeadline: stored.gateHeadline ?? "",
        gateText: stored.gateText ?? "",
        gateButton: stored.gateButton ?? "",
        entry: entryApiBody({ ...(stored.entry ?? {}), finePrint: str(form, "finePrint", 300) }),
      },
    };
  }
  const access = strings(form, "accessPublicationIds");
  const signup = strings(form, "signupPublicationIds");
  if (access.some((id) => !allowed.paidPublicationIds.includes(id))) return { ok: false, error: "Members-only publications must be this brand's paid publications." };
  if (signup.some((id) => !allowed.freePublicationIds.includes(id))) return { ok: false, error: "Sign-up publications must be this brand's free publications." };
  const layout = (str(form, "layout") || "page") as EntryLayout;
  if (!ENTRY_LAYOUTS.includes(layout)) return { ok: false, error: "Pick a layout." };
  const landingUrl = str(form, "landingUrl", 2000);
  if (!HTTPS(landingUrl)) return { ok: false, error: "Landing page elsewhere: use an https:// link." };
  const heroKind = (str(form, "heroKind") || "offair") as HeroKind;
  if (!HERO_KINDS.includes(heroKind)) return { ok: false, error: "Pick what sits at the top of the page." };
  if ((heroKind === "image" || heroKind === "video") && !uploads.heroUrl) return { ok: false, error: `Upload the ${heroKind === "image" ? "picture" : "video"} for the top of the page, or pick another option.` };
  for (const u of [uploads.heroUrl, uploads.hostPhotoUrl]) if (u && !/^https:\/\/\S+$/i.test(u)) return { ok: false, error: "Uploaded files must be https:// addresses." };
  const learn = str(form, "learn", 2000)
    .split(/\n+/)
    .map((l) => l.trim().slice(0, 160))
    .filter(Boolean);
  if (learn.length > 5) return { ok: false, error: "What you'll learn: up to 5 lines." };
  // Unticked = the room theme's card color.
  const cardRaw = str(form, "cardColorOwn") === "on" ? str(form, "cardColor", 20) : "";
  const cardColor = cardRaw ? normalizeColor(cardRaw) : null;
  if (cardRaw && !cardColor) return { ok: false, error: "Card color: use a hex code like #1D4ED8." };
  const fields: Partial<Record<EntryFieldKey, EntryFieldState>> = {};
  for (const key of ENTRY_FIELD_KEYS) {
    const v = (str(form, `field_${key}`) || "off") as EntryFieldState;
    if (!ENTRY_FIELD_STATES.includes(v)) return { ok: false, error: `Pick how to ask for ${ENTRY_FIELD_LABELS[key].toLowerCase()}.` };
    fields[key] = v;
  }
  const questionLabel = str(form, "questionLabel", 160);
  if (fields.question !== "off" && !questionLabel) return { ok: false, error: "Write the question you want to ask, or turn it off." };
  const afterKind = (str(form, "afterKind") || "thanks") as AfterKind;
  if (!AFTER_KINDS.includes(afterKind)) return { ok: false, error: "Pick what happens after they sign up." };
  const afterUrl = str(form, "afterUrl", 2000);
  if (afterKind === "url" && (!afterUrl || !HTTPS(afterUrl))) return { ok: false, error: "After they sign up: give the page's https:// link." };
  const straight = wholeIn(form, "straightInMinutes", 0, 240, 15, "Straight in");
  if (!straight.ok) return straight;
  const on = (key: string) => str(form, key) === "on";
  return {
    ok: true,
    values: {
      gate,
      // Only the list that matches the gate is kept, so a room never carries a stale list.
      accessPublicationIds: gate === "MEMBERS" ? access : [],
      signupPublicationIds: gate === "SIGNUP" ? signup : [],
      gateStyle: layout === "overlay" ? "OVERLAY" : "PAGE",
      gateHeadline: str(form, "gateHeadline", 120),
      gateText: str(form, "gateText", 600),
      gateButton: str(form, "gateButton", 40),
      entry: entryApiBody({
        style: layout === "quick" ? "quick" : "page",
        landingUrl: landingUrl || null,
        eyebrow: str(form, "eyebrow", 80),
        hero: { kind: heroKind, url: heroKind === "image" || heroKind === "video" ? uploads.heroUrl : null },
        learn,
        showWhen: on("showWhen"),
        showHost: on("showHost"),
        hostTitle: str(form, "hostTitle", 120),
        hostPhotoUrl: uploads.hostPhotoUrl,
        showCount: on("showCount"),
        cardColor,
        fields,
        questionLabel,
        smsConsent: str(form, "smsConsent", 400),
        finePrint: str(form, "finePrint", 300),
        memberTab: on("memberTab"),
        after: {
          kind: afterKind,
          url: afterKind === "url" ? afterUrl : null,
          straightInMinutes: straight.values,
          calendarButtons: on("calendarButtons"),
          headline: str(form, "afterHeadline", 120),
        },
      }),
    },
  };
}

// Links -----------------------------------------------------------------------------------------

export const SHORT_CODE = /^[A-Za-z0-9-]{2,24}$/;
export const MERGE_PLATFORMS = ["other", "mailchimp", "klaviyo", "iterable"] as const;
export type MergePlatform = (typeof MERGE_PLATFORMS)[number];
export const MERGE_TAGS: Record<MergePlatform, { label: string; name: string; email: string }> = {
  other: { label: "Other", name: "{{first_name}}", email: "{{email}}" },
  mailchimp: { label: "Mailchimp", name: "*|FNAME|*", email: "*|EMAIL|*" },
  klaviyo: { label: "Klaviyo", name: "{{ first_name }}", email: "{{ email }}" },
  iterable: { label: "Iterable", name: "{{firstName}}", email: "{{email}}" },
};

/**
 * The links people paste into emails. Merge tags are left as typed (their braces and pipes must
 * reach the email platform unencoded); everything else is encoded.
 */
export function roomLinks(
  base: string,
  room: { slug: string; shortCode?: string | null },
  opts: { session?: string; platform?: MergePlatform; source?: string } = {},
): { room: string; join: string; short: string | null } {
  const origin = base.replace(/\/+$/, "");
  const slug = encodeURIComponent(room.slug);
  const q = (pairs: [string, string, boolean?][]) => {
    const parts = pairs.filter(([, v]) => v !== "").map(([k, v, raw]) => `${k}=${raw ? v : encodeURIComponent(v)}`);
    return parts.length ? `?${parts.join("&")}` : "";
  };
  const session = opts.session ?? "";
  const source = (opts.source ?? "").trim().slice(0, 80);
  const tags = MERGE_TAGS[opts.platform ?? "other"];
  return {
    room: roomsAt(origin, `/${slug}${q([["session", session], ["utm_source", source]])}`),
    join: roomsAt(origin, `/j/${slug}${q([["name", tags.name, true], ["email", tags.email, true], ["session", session], ["utm_source", source]])}`),
    short: room.shortCode ? roomsAt(origin, `/s/${encodeURIComponent(room.shortCode)}`) : null,
  };
}

// Before the show and the evergreen schedule ------------------------------------------------------

export const COUNTDOWN_SOURCES = ["CALENDAR", "MANUAL", "NONE"] as const;
export type CountdownSource = (typeof COUNTDOWN_SOURCES)[number];

/** The countdown look while viewers wait (live rooms before Go live, evergreen rooms before a session). */
export type CountdownLook = {
  countdownStyle: "TIMER" | "VIDEO";
  countdownHeadline: string;
  countdownText: string;
  countdownAddToCalendar: boolean;
  countdownVideoUrl: string | null;
  countdownVideoSeconds: number | null;
  countdownVideoLoop: boolean;
  countdownTimerFirst: boolean;
  /** Show the countdown only this many minutes before the start; null = always. */
  countdownLeadMinutes: number | null;
};

/** `video` = the countdown video already stored or just uploaded (the action handles the file). */
export function parseCountdownLook(form: FormLike, video: string | null): Parsed<CountdownLook> {
  const style = str(form, "countdownStyle") === "VIDEO" ? "VIDEO" : "TIMER";
  if (video && !/^https:\/\/\S+$/i.test(video)) return { ok: false, error: "The countdown video must be an https:// address." };
  if (style === "VIDEO" && !video) return { ok: false, error: "Upload the countdown video (MP4), or pick Countdown timer." };
  const lengthRaw = str(form, "countdownVideoLength", 20);
  const seconds = parseDuration(lengthRaw);
  if ((lengthRaw && seconds === null) || (seconds !== null && (!Number.isFinite(seconds) || seconds <= 0))) return { ok: false, error: "Countdown video length: use m:ss (like 5:00)." };
  const loop = str(form, "countdownVideoLoop") === "loop";
  if (style === "VIDEO" && !loop && seconds === null) return { ok: false, error: "Give the countdown video's length, so it can end exactly at the start time." };
  const leadRaw = str(form, "countdownLeadMinutes", 10);
  const lead = leadRaw === "" ? null : Number(leadRaw);
  if (lead !== null && (!Number.isInteger(lead) || lead < 1 || lead > 10080)) return { ok: false, error: "Show the countdown: a whole number of minutes from 1 to 10080, or leave it blank for always." };
  return {
    ok: true,
    values: {
      countdownStyle: style,
      countdownHeadline: str(form, "countdownHeadline", 120),
      countdownText: str(form, "countdownText", 300),
      countdownAddToCalendar: str(form, "countdownAddToCalendar") === "on",
      countdownVideoUrl: video,
      countdownVideoSeconds: seconds,
      countdownVideoLoop: loop,
      countdownTimerFirst: str(form, "countdownTimerFirst") === "on",
      countdownLeadMinutes: lead,
    },
  };
}

export type BeforeShowValues = CountdownLook & {
  countdownSource: CountdownSource;
  calendarEventRef: string | null;
  startsAt: string | null;
  autoGoLive: boolean;
};

/**
 * "Before the show" for live rooms. A Calendar start is checked by the action (the event must be
 * one of the brand's) and its time is filled in from the event; `eventStart` is that time.
 */
export function parseBeforeShow(form: FormLike, toIso: (local: string) => string | null, video: string | null, eventStart: string | null): Parsed<BeforeShowValues> {
  const source = (str(form, "countdownSource") || "NONE") as CountdownSource;
  if (!COUNTDOWN_SOURCES.includes(source)) return { ok: false, error: "Pick when the show starts." };
  let startsAt: string | null = null;
  let calendarEventRef: string | null = null;
  if (source === "CALENDAR") {
    calendarEventRef = str(form, "calendarEventRef", 64) || null;
    if (!calendarEventRef) return { ok: false, error: "Pick the Calendar event." };
    if (!eventStart) return { ok: false, error: "That Calendar event has no date and start time yet. Add them in Calendar, or set the time by hand." };
    startsAt = eventStart;
  } else if (source === "MANUAL") {
    const raw = str(form, "startsAt", 40);
    startsAt = raw ? toIso(raw) : null;
    if (!startsAt) return { ok: false, error: "Pick the start date and time." };
  }
  const look = parseCountdownLook(form, video);
  if (!look.ok) return look;
  return { ok: true, values: { countdownSource: source, calendarEventRef, startsAt, autoGoLive: str(form, "autoGoLive") === "on", ...look.values } };
}

export const EVERGREEN_TYPES = ["JIT", "WEEKLY", "ONCE"] as const;
export type EvergreenType = (typeof EVERGREEN_TYPES)[number];
export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
export const EVERGREEN_EVERY = [15, 30, 60, 120] as const;
export const EVERGREEN_MIN_WAIT = [0, 2, 5, 10, 15] as const;

export type EvergreenPlanValues = {
  type: EvergreenType;
  everyMinutes?: number;
  minWaitMinutes?: number;
  activeFrom?: string;
  activeTo?: string;
  days?: number[];
  times?: string[];
  onceAt?: string;
  timeZone: string;
  choices?: number;
  watchNow?: boolean;
  lateJoinMinutes?: number;
  blackoutDates?: string[];
  afterEnd?: { kind: "END" } | { kind: "REPLAY"; hours: number } | { kind: "REDIRECT"; url: string } | { kind: "NEXT" };
};

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** "8:30 pm", "20:30", "8pm" → "20:30"; null when it isn't a time. */
export function parseClock(raw: string): string | null {
  const m = /^\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm|a|p)?\s*$/i.exec(raw);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2] ?? "0");
  const ap = m[3]?.toLowerCase();
  if (min > 59) return null;
  if (ap) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (ap.startsWith("p") ? 12 : 0);
  } else if (h > 23) return null;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

/** The Evergreen schedule form → evergreenPlan. `zones` = the time zones offered besides VIEWER. */
export function parseEvergreenPlan(form: FormLike, toIso: (local: string) => string | null, zones: readonly string[]): Parsed<EvergreenPlanValues> {
  const type = (str(form, "planType") || "JIT") as EvergreenType;
  if (!EVERGREEN_TYPES.includes(type)) return { ok: false, error: "Pick a schedule." };
  const timeZone = str(form, "planZone") || "VIEWER";
  if (timeZone !== "VIEWER" && !zones.includes(timeZone)) return { ok: false, error: "Pick a time zone." };
  const plan: EvergreenPlanValues = { type, timeZone };
  if (type === "JIT") {
    const every = wholeIn(form, "planEvery", 5, 1440, 30, "Starts every");
    if (!every.ok) return every;
    const wait = wholeIn(form, "planMinWait", 0, 60, 5, "Wait at least");
    if (!wait.ok) return wait;
    plan.everyMinutes = every.values;
    plan.minWaitMinutes = wait.values;
    if (str(form, "planHours") === "between") {
      const from = parseClock(str(form, "planFrom", 10));
      const to = parseClock(str(form, "planTo", 10));
      if (!from || !to) return { ok: false, error: "Only between: give both times, like 8:00 AM and 10:00 PM." };
      if (from === to) return { ok: false, error: "Only between: the two times must differ." };
      plan.activeFrom = from;
      plan.activeTo = to;
    }
  } else if (type === "WEEKLY") {
    const days = strings(form, "planDays").map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6);
    if (!days.length) return { ok: false, error: "Tick at least one day." };
    const times = str(form, "planTimes", 400)
      .split(/[,\n]+/)
      .map((t) => t.trim())
      .filter(Boolean);
    const parsed = times.map(parseClock);
    if (!times.length || parsed.some((t) => !t)) return { ok: false, error: "Times: one or more times like 12:00 PM, 8:00 PM." };
    const unique = [...new Set(parsed as string[])].sort();
    if (unique.length > 12) return { ok: false, error: "Up to 12 times a day." };
    plan.days = [...new Set(days)].sort();
    plan.times = unique;
  } else {
    const raw = str(form, "planOnceAt", 40);
    const at = raw ? toIso(raw) : null;
    if (!at) return { ok: false, error: "Pick the date and time of the showing." };
    plan.onceAt = at;
  }
  if (type !== "ONCE") {
    const choices = wholeIn(form, "planChoices", 1, 5, 3, "Sessions to pick from");
    if (!choices.ok) return choices;
    plan.choices = choices.values;
    plan.watchNow = str(form, "planWatchNow") === "on";
  }
  if (str(form, "planLate") === "on") {
    const late = wholeIn(form, "planLateMinutes", 0, 120, 15, "Late arrivals");
    if (!late.ok) return late;
    plan.lateJoinMinutes = late.values;
  } else plan.lateJoinMinutes = 0;
  const blackout = str(form, "planBlackout", 1000)
    .split(/[,\s]+/)
    .map((d) => d.trim())
    .filter(Boolean);
  const realDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;
  if (blackout.some((d) => !realDate(d))) return { ok: false, error: "Skip these dates: use dates like 2026-12-25." };
  if (blackout.length > 60) return { ok: false, error: "Up to 60 skipped dates." };
  plan.blackoutDates = [...new Set(blackout)].sort();
  const after = str(form, "planAfter") || "REPLAY";
  if (after === "REPLAY") {
    const hours = wholeIn(form, "planReplayHours", 1, 720, 48, "Replay hours");
    if (!hours.ok) return hours;
    plan.afterEnd = { kind: "REPLAY", hours: hours.values };
  } else if (after === "REDIRECT") {
    const url = str(form, "planRedirect", 2000);
    if (!url || !HTTPS(url)) return { ok: false, error: "After it ends: the page must be an https:// link." };
    plan.afterEnd = { kind: "REDIRECT", url };
  } else if (after === "NEXT") plan.afterEnd = { kind: "NEXT" };
  else if (after === "END") plan.afterEnd = { kind: "END" };
  else return { ok: false, error: "Pick what happens after it ends." };
  return { ok: true, values: plan };
}

/** The recording fields of the Evergreen schedule. */
export function parseRecording(form: FormLike): Parsed<{ recordingUrl: string | null; recordingSeconds: number | null }> {
  const recordingUrl = str(form, "recordingUrl", 2000);
  if (!HTTPS(recordingUrl)) return { ok: false, error: "The recording must be an https:// link." };
  const recordingRaw = str(form, "recordingLength", 20);
  const recordingSeconds = parseDuration(recordingRaw);
  if ((recordingRaw && recordingSeconds === null) || (recordingSeconds !== null && (!Number.isFinite(recordingSeconds) || recordingSeconds <= 0))) return { ok: false, error: "Recording length: use h:mm:ss (like 1:02:30) or minutes." };
  return { ok: true, values: { recordingUrl: recordingUrl || null, recordingSeconds } };
}

/** The off-air picture: shown full size while the room is off air, until the countdown starts. `image` = stored or just uploaded. */
export function parseOffAir(form: FormLike, image: string | null): Parsed<{ offlineImageUrl: string | null; offlineImageLink: string | null }> {
  if (image && !/^https:\/\/\S+$/i.test(image)) return { ok: false, error: "The off-air picture must be an https:// address." };
  const link = str(form, "offlineImageLink", 2000);
  if (!HTTPS(link)) return { ok: false, error: "The off-air picture's link must be an https:// address." };
  return { ok: true, values: { offlineImageUrl: image, offlineImageLink: image && link ? link : null } };
}

export type RoomResource = { title: string; body: string; url: string };
export const RESOURCES_MAX = 12;

/**
 * The Resources form → the room's cards, in order. Rows come as parallel lists (resTitle, resBody,
 * resUrl); blank rows are dropped, rows ticked in resRemove (by row number) are removed, and
 * `move` ("3:up" / "3:down") moves one row.
 */
export function parseResources(form: FormLike): Parsed<RoomResource[]> {
  const all = (key: string) => (form.getAll ? form.getAll(key) : [form.get(key)]).map((v) => (typeof v === "string" ? v.trim() : ""));
  const titles = all("resTitle");
  const bodies = all("resBody");
  const urls = all("resUrl");
  const remove = new Set(strings(form, "resRemove").map(Number));
  const rows: RoomResource[] = [];
  for (let i = 0; i < titles.length; i++) {
    const title = (titles[i] ?? "").slice(0, 120);
    const body = (bodies[i] ?? "").slice(0, 300);
    const url = (urls[i] ?? "").slice(0, 2000);
    if (remove.has(i) || (!title && !body && !url)) continue;
    if (!title) return { ok: false, error: `Resource ${rows.length + 1}: give it a title.` };
    if (!url || !HTTPS(url)) return { ok: false, error: `"${title}": the link must be an https:// address.` };
    rows.push({ title, body, url });
  }
  if (rows.length > RESOURCES_MAX) return { ok: false, error: `Up to ${RESOURCES_MAX} resources.` };
  const move = /^(\d{1,2}):(up|down)$/.exec(str(form, "move", 10));
  if (move) {
    // The row number counts every row on the form; find where that row ended up.
    const from = Number(move[1]);
    const kept = titles.map((_, i) => i).filter((i) => !remove.has(i) && ((titles[i] ?? "") || (bodies[i] ?? "") || (urls[i] ?? "")));
    const at = kept.indexOf(from);
    const to = move[2] === "up" ? at - 1 : at + 1;
    if (at >= 0 && to >= 0 && to < rows.length) [rows[at], rows[to]] = [rows[to]!, rows[at]!];
  }
  return { ok: true, values: rows };
}

/** "20:30" → "8:30 PM". */
export function clockLabel(hhmm: string): string {
  if (!HHMM.test(hhmm)) return hhmm;
  const [h, m] = hhmm.split(":").map(Number) as [number, number];
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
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

/**
 * The call-to-action editor form → the admin API body. Only the settings the kind has are read
 * (CTA_KIND_FIELDS); the rest are left out of `style` or sent as null. `image` is the picture
 * already stored or just uploaded (the action handles the file), null for none.
 */
export function parseCtaForm(form: FormLike, toIso: (local: string) => string | null, image: string | null = null): Parsed<CtaFormValues> {
  const kind = str(form, "kind") as CtaKind;
  if (!CTA_KINDS.includes(kind)) return { ok: false, error: "Pick a kind of call-to-action." };
  const has = CTA_KIND_FIELDS[kind];
  const name = str(form, "name", 120);
  if (!name) return { ok: false, error: "Give it a name staff will recognize." };
  const trigger = (str(form, "trigger") || "MANUAL") as CtaTrigger;
  if (!CTA_TRIGGERS.includes(trigger)) return { ok: false, error: "Pick when it shows." };
  const buttonUrl = has.button ? str(form, "buttonUrl", 2000) : "";
  if (!HTTPS(buttonUrl)) return { ok: false, error: `The ${kind === "PINNED" ? "link" : "button link"} must be an https:// link.` };
  const minuteRaw = str(form, "triggerMinute", 10);
  const minute = minuteRaw === "" ? null : Number(minuteRaw);
  if (minute !== null && (!Number.isInteger(minute) || minute < 0 || minute > 1440)) return { ok: false, error: "Minutes must be a whole number from 0 to 1440." };
  if ((trigger === "AT_MINUTE" || trigger === "WATCHED_MINUTES") && minute === null) return { ok: false, error: "Say after how many minutes it shows." };
  const atRaw = str(form, "triggerAt", 40);
  const triggerAt = atRaw ? toIso(atRaw) : null;
  if (trigger === "AT_TIME" && !triggerAt) return { ok: false, error: "Pick the time it shows." };
  const countdownOn = has.countdown && str(form, "countdownOn") === "on";
  const countdownRaw = countdownOn ? str(form, "countdownEndsAt", 40) : "";
  const countdownEndsAt = countdownRaw ? toIso(countdownRaw) : null;
  if (countdownOn && !countdownEndsAt) return { ok: false, error: "Pick when the countdown ends." };
  const colors = {} as Record<"colorBg" | "colorText" | "colorButton" | "colorButtonText", string | null>;
  const wants = { colorBg: true, colorText: true, colorButton: has.button, colorButtonText: has.buttonTextColor } as const;
  for (const key of ["colorBg", "colorText", "colorButton", "colorButtonText"] as const) {
    if (!wants[key]) {
      colors[key] = null;
      continue;
    }
    const raw = str(form, key, 20);
    const color = raw ? normalizeColor(raw) : null;
    if (raw && !color) return { ok: false, error: "Colors: use a color like #1d4ed8." };
    colors[key] = color;
  }
  const style = parseCtaStyle(form, kind, image);
  if (!style.ok) return style;
  return {
    ok: true,
    values: {
      kind,
      name,
      headline: str(form, "headline", 200),
      body: has.body ? str(form, "body", 1000) : "",
      buttonText: has.button ? str(form, "buttonText", 60) : "",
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

/** The look fields → `style`, with only the parts this kind uses. */
export function parseCtaStyle(form: FormLike, kind: CtaKind, image: string | null = null): Parsed<CtaStyle> {
  const has = CTA_KIND_FIELDS[kind];
  const d = ctaLookOf(kind, null);
  const style: CtaStyle = {};
  const box: NonNullable<CtaStyle["box"]> = {};
  if (has.boxToggle) box.show = str(form, "styleBox") === "on";
  if (kind === "POPUP") box.show = true;
  if (has.opacity) {
    const opacity = wholeIn(form, "styleOpacity", 0, 100, d.box.opacity, "Background transparency");
    if (!opacity.ok) return opacity;
    box.opacity = opacity.values;
  }
  if (has.border) {
    const borderStyle = (str(form, "styleBorder") || d.box.borderStyle) as CtaBorderStyle;
    if (!CTA_BORDER_STYLES.includes(borderStyle)) return { ok: false, error: "Pick a border style." };
    const raw = str(form, "styleBorderColor", 20);
    const borderColor = raw ? normalizeColor(raw) : d.box.borderColor;
    if (!borderColor) return { ok: false, error: "Border color: use a color like #c49a4e." };
    const width = wholeIn(form, "styleBorderWidth", 0, 8, d.box.borderWidth, "Border width");
    if (!width.ok) return width;
    const radius = wholeIn(form, "styleBoxRadius", 0, 32, d.box.radius, "Corner rounding");
    if (!radius.ok) return radius;
    Object.assign(box, { borderStyle, borderColor, borderWidth: width.values, radius: radius.values });
  }
  if (Object.keys(box).length) style.box = box;
  if (has.buttonLook) {
    const fontSize = wholeIn(form, "styleFontSize", 12, 40, d.button.fontSize, "Font size");
    if (!fontSize.ok) return fontSize;
    const radius = wholeIn(form, "styleButtonRadius", 0, 40, d.button.radius, "Button corner rounding");
    if (!radius.ok) return radius;
    const effect = (str(form, "styleEffect") || "none") as CtaEffect;
    if (!CTA_EFFECTS.includes(effect)) return { ok: false, error: "Pick a button effect." };
    style.button = { fontSize: fontSize.values, radius: radius.values, effect, ...(has.fullWidth ? { fullWidth: str(form, "styleFullWidth") === "on" } : {}) };
  }
  if (has.center) style.align = str(form, "styleCenter") === "on" ? "center" : "left";
  if (has.finePrint) style.finePrint = str(form, "styleFinePrint", 300);
  if (has.afterText) style.afterText = str(form, "styleAfterText", 300);
  if (has.badges) {
    const badges = strings(form, "styleBadges");
    if (badges.some((b) => !(CTA_BADGES as readonly string[]).includes(b))) return { ok: false, error: "Pick card and trust icons from the list." };
    style.badges = CTA_BADGES.filter((b) => badges.includes(b));
  }
  if (has.image) {
    const position = (str(form, "imagePosition") || "top") as CtaImagePosition;
    if (!CTA_IMAGE_POSITIONS.includes(position)) return { ok: false, error: "Pick where the image goes." };
    if (image && !/^https:\/\/\S+$/i.test(image)) return { ok: false, error: "The image must be an https:// address." };
    style.image = image ? { url: image, position } : null;
  }
  if (has.closable) style.closable = str(form, "closable") === "on";
  if (has.countdown && str(form, "countdownOn") === "on") {
    const positions = (CTA_COUNTDOWN_POSITIONS as Record<string, readonly (readonly [string, string])[]>)[kind] ?? [];
    const position = str(form, "countdownPosition") || positions[0]?.[0] || "top";
    if (!positions.some(([v]) => v === position)) return { ok: false, error: "Pick where the timer goes." };
    style.countdown = { label: str(form, "countdownLabel", 60), position: position as CtaCountdownPosition, hideWhenDone: str(form, "countdownHide") === "on" };
  }
  return { ok: true, values: style };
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

/**
 * Every Webinar Rooms page and API is under /live (its Next.js basePath), on any address: a
 * brand's own domain, the organization's PubCommand address (proxied, apps/web/src/middleware.ts)
 * or ROOMS_PUBLIC_URL. This is the one place the prefix is written.
 */
export const ROOMS_BASE_PATH = "/live";

/** A Rooms address on an origin: ("https://x.com", "/s/ab") → "https://x.com/live/s/ab". Paths already under /live are left alone. */
export function roomsAt(origin: string, path: string): string {
  const base = origin.replace(/\/+$/, "");
  const p = path.startsWith("/") ? path : `/${path}`;
  const under = p === ROOMS_BASE_PATH || p.startsWith(`${ROOMS_BASE_PATH}/`) || p.startsWith(`${ROOMS_BASE_PATH}?`);
  return `${base}${under ? p : `${ROOMS_BASE_PATH}${p === "/" ? "" : p}`}`;
}

/** A room's viewer link: <origin>/live/<slug>. */
export function roomUrl(base: string, slug: string): string {
  return roomsAt(base, `/${encodeURIComponent(slug)}`);
}

/** The room settings to send on update: the link name only when it changed (Webinar Rooms re-checks a sent one against its reserved names). */
export function roomUpdateValues<T extends { slug: string }>(values: T, currentSlug: string | null | undefined): T | Omit<T, "slug"> {
  if (values.slug !== currentSlug) return values;
  const { slug: _unchanged, ...rest } = values;
  return rest;
}

/** Link names Webinar Rooms keeps for its own pages (RESERVED_SLUGS in its src/lib/paths.ts). */
export const RESERVED_ROOM_SLUGS = ["account", "admin", "api", "j", "p", "r", "s", "staff", "preview", "brand", "ivs", "_next", "live"] as const;

/** Webinar Rooms' own message for a reserved link name. */
export const RESERVED_SLUG_MESSAGE = "That address is taken by a page of its own";

/** Why a room link name can't be used, or null. `short` is the message for one that is too short or has other characters. */
export function roomSlugProblem(slug: string, short = "The link name needs at least two letters or numbers."): string | null {
  if ((RESERVED_ROOM_SLUGS as readonly string[]).includes(slug)) return `${RESERVED_SLUG_MESSAGE}. Pick another link name than "${slug}".`;
  if (!SLUG.test(slug)) return short;
  return null;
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

// Top bar -----------------------------------------------------------------------------------------

/** Links in the room's header: the brand's (on its theme), or a room's own. */
export const TOP_BAR_MAX_LINKS = 8;
export const TOP_BAR_MAX_CHILDREN = 8;
export const TOP_BAR_SHOW = ["all", "signedIn", "members"] as const;
export type TopBarShow = (typeof TOP_BAR_SHOW)[number];
export const TOP_BAR_SHOW_LABELS: Record<TopBarShow, string> = { all: "Everyone", signedIn: "Signed-in viewers", members: "Paid members only" };
export type TopBarChild = { label: string; url: string; newTab: boolean };
export type TopBarLink = TopBarChild & { show: TopBarShow; children: TopBarChild[] };
export type TopBar = { links: TopBarLink[]; button: { label: string; url: string } | null; profileMenu: boolean };

/** A room's header links: the brand's, its own, or none. */
export const TOP_BAR_MODES = ["brand", "own", "none"] as const;
export type TopBarMode = (typeof TOP_BAR_MODES)[number];
export const TOP_BAR_MODE_LABELS: Record<TopBarMode, [string, string]> = {
  brand: ["The brand's top bar", "The links set on Branding → Top bar, shared by the brand's rooms."],
  own: ["This room's own links", "Different links for this room only."],
  none: ["No links", "Just the logo (and the viewer's profile menu)."],
};
/** Webinar Rooms stores the mode in capitals. */
export const TOP_BAR_MODE_API: Record<TopBarMode, "BRAND" | "OWN" | "NONE"> = { brand: "BRAND", own: "OWN", none: "NONE" };

export function topBarModeOf(value: unknown): TopBarMode {
  const v = typeof value === "string" ? value.toLowerCase() : "";
  return (TOP_BAR_MODES as readonly string[]).includes(v) ? (v as TopBarMode) : "brand";
}

/** An https:// link or a path on the rooms site (/live/other-room). */
export const NAV_URL = (v: string) => /^https:\/\/[^\s]+$/i.test(v) || /^\/[\w./?=&%#-]*$/.test(v);

function rec(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

/** A stored top bar (any shape) → a full one, for the editor. */
export function topBarOf(stored: unknown): TopBar {
  const s = rec(stored);
  const child = (c: unknown): TopBarChild | null => {
    const o = rec(c);
    return typeof o.label === "string" && typeof o.url === "string" ? { label: o.label, url: o.url, newTab: o.newTab === true } : null;
  };
  const links = (Array.isArray(s.links) ? s.links : []).flatMap((l): TopBarLink[] => {
    const base = child(l);
    if (!base) return [];
    const o = rec(l);
    const show = (TOP_BAR_SHOW as readonly unknown[]).includes(o.show) ? (o.show as TopBarShow) : "all";
    const children = (Array.isArray(o.children) ? o.children : []).map(child).filter((c): c is TopBarChild => c !== null);
    return [{ ...base, show, children }];
  });
  const b = rec(s.button);
  const button = typeof b.label === "string" && typeof b.url === "string" && b.label ? { label: b.label, url: b.url } : null;
  return { links, button, profileMenu: s.profileMenu !== false };
}

/**
 * The top bar editor → a top bar. Rows are numbered: link i is tbLabel.i, tbUrl.i, tbNewTab.i,
 * tbShow.i, tbRemove.i; its menu item j is tbLabel.i.j, tbUrl.i.j, tbNewTab.i.j, tbRemove.i.j.
 * Blank rows are dropped (a blank link drops its menu too). tbMove "i:up" or "i.j:down" moves one
 * row. The button is tbButtonLabel + tbButtonUrl; tbProfileMenu "on" shows the profile menu.
 */
export function parseTopBar(form: FormLike): Parsed<TopBar> {
  const ROWS = 16;
  const row = (key: string) => ({
    label: str(form, `tbLabel.${key}`, 41),
    url: str(form, `tbUrl.${key}`, 2001),
    newTab: str(form, `tbNewTab.${key}`) === "on",
    remove: str(form, `tbRemove.${key}`) === "on",
  });
  const check = (r: { label: string; url: string }, max: number, what: string): string | null => {
    if (!r.label) return `${what}: give it a label.`;
    if (r.label.length > max) return `"${r.label.slice(0, max)}…": labels can be up to ${max} characters.`;
    if (!r.url) return `"${r.label}": add its link.`;
    if (r.url.length > 2000 || !NAV_URL(r.url)) return `"${r.label}": the link must start with https:// or be a path like /live/other-room.`;
    return null;
  };
  const links: (TopBarLink & { at: number; kids: number[] })[] = [];
  for (let i = 0; i < ROWS; i++) {
    const r = row(String(i));
    if (r.remove || (!r.label && !r.url)) continue;
    const bad = check(r, 40, `Link ${links.length + 1}`);
    if (bad) return { ok: false, error: bad };
    const showRaw = str(form, `tbShow.${i}`);
    const show = (TOP_BAR_SHOW as readonly string[]).includes(showRaw) ? (showRaw as TopBarShow) : "all";
    const children: TopBarChild[] = [];
    const kids: number[] = [];
    for (let j = 0; j < ROWS; j++) {
      const c = row(`${i}.${j}`);
      if (c.remove || (!c.label && !c.url)) continue;
      const badChild = check(c, 40, `"${r.label}" menu item ${children.length + 1}`);
      if (badChild) return { ok: false, error: badChild };
      children.push({ label: c.label, url: c.url, newTab: c.newTab });
      kids.push(j);
    }
    if (children.length > TOP_BAR_MAX_CHILDREN) return { ok: false, error: `"${r.label}": up to ${TOP_BAR_MAX_CHILDREN} menu items.` };
    links.push({ label: r.label, url: r.url, newTab: r.newTab, show, children, at: i, kids });
  }
  if (links.length > TOP_BAR_MAX_LINKS) return { ok: false, error: `Up to ${TOP_BAR_MAX_LINKS} links.` };
  const swap = <T>(list: T[], at: number, dir: string) => {
    const to = dir === "up" ? at - 1 : at + 1;
    if (at >= 0 && to >= 0 && to < list.length) [list[at], list[to]] = [list[to]!, list[at]!];
  };
  const move = /^(\d{1,2})(?:\.(\d{1,2}))?:(up|down)$/.exec(str(form, "tbMove", 12));
  if (move) {
    const li = links.findIndex((l) => l.at === Number(move[1]));
    if (move[2] === undefined) swap(links, li, move[3]!);
    else if (li >= 0) {
      const link = links[li]!;
      const ci = link.kids.indexOf(Number(move[2]));
      swap(link.children, ci, move[3]!);
    }
  }
  const buttonLabel = str(form, "tbButtonLabel", 31);
  const buttonUrl = str(form, "tbButtonUrl", 2001);
  let button: TopBar["button"] = null;
  if (buttonLabel || buttonUrl) {
    const bad = check({ label: buttonLabel, url: buttonUrl }, 30, "Button");
    if (bad) return { ok: false, error: bad };
    button = { label: buttonLabel, url: buttonUrl };
  }
  return {
    ok: true,
    values: {
      links: links.map(({ label, url, newTab, show, children }) => ({ label, url, newTab, show, children })),
      button,
      profileMenu: str(form, "tbProfileMenu") === "on",
    },
  };
}

/** A top bar for the admin API: empty parts are left out, never null. A room's own bar leaves out profileMenu (the brand's applies). */
export function topBarApiBody(bar: TopBar, opts: { profileMenu?: boolean } = {}): Record<string, unknown> {
  const item = (c: TopBarChild) => ({ label: c.label, url: c.url, ...(c.newTab ? { newTab: true } : {}) });
  const out: Record<string, unknown> = {};
  if (bar.links.length)
    out.links = bar.links.map((l) => ({ ...item(l), show: l.show, ...(l.children.length ? { children: l.children.map(item) } : {}) }));
  if (bar.button) out.button = { label: bar.button.label, url: bar.button.url };
  if (opts.profileMenu !== false) out.profileMenu = bar.profileMenu;
  return out;
}

// Chat rules --------------------------------------------------------------------------------------

/**
 * Moderation and viewer profile rules. The brand's are on its theme; a room can override any part
 * (missing parts follow the brand). blockedWords missing = Webinar Rooms' standard starter list.
 */
export type ChatRules = {
  blockedWords?: string[];
  wordAction: "hold" | "block" | "star";
  links: "allow" | "list" | "staff";
  linkDomains: string[];
  slowSeconds: number;
  newViewerWaitSeconds: number;
  caps: "lower" | "allow";
  duplicates: "block" | "allow";
  holdAll: boolean;
  reports: boolean;
  reportThreshold: number;
  displayNames: boolean;
  photos: boolean;
  photoReview: "after" | "before";
  replies: boolean;
};

export const CHAT_RULE_CHOICES = {
  wordAction: { hold: "Hold the message for a moderator", block: "Block it (the sender is told)", star: "Post it with the words starred out" },
  links: { allow: "Anyone may post links", list: "Only links to the sites listed below", staff: "Only staff may post links" },
  caps: { lower: "Turn ALL-CAPS messages into normal case", allow: "Leave capitals as typed" },
  duplicates: { block: "Block the same message sent twice in a row", allow: "Allow repeats" },
  photoReview: { after: "Show new photos at once (moderators can remove them)", before: "A moderator approves each new photo first" },
} as const;

export const CHAT_RULE_CHOICE_TITLES: Record<keyof typeof CHAT_RULE_CHOICES, string> = {
  wordAction: "Blocked words",
  links: "Links",
  caps: "Capitals",
  duplicates: "Repeated messages",
  photoReview: "New profile photos",
};

export const CHAT_RULE_LIMITS = {
  slowSeconds: { min: 0, max: 300, label: "Slow mode" },
  newViewerWaitSeconds: { min: 0, max: 3600, label: "New viewers wait" },
  reportThreshold: { min: 2, max: 20, label: "Reports before a message is held" },
} as const;

export const CHAT_RULE_SWITCHES = {
  holdAll: "Hold every viewer message for a moderator",
  reports: "Viewers can report messages",
  displayNames: "Viewers can pick a display name",
  photos: "Viewers can add a profile photo",
  replies: "Viewers can reply to a message",
} as const;

const CHAT_RULE_DEFAULTS = {
  wordAction: "hold",
  links: "list",
  slowSeconds: 0,
  newViewerWaitSeconds: 0,
  caps: "lower",
  duplicates: "block",
  holdAll: false,
  reports: true,
  reportThreshold: 3,
  displayNames: true,
  photos: true,
  photoReview: "after",
  replies: true,
} as const satisfies Omit<ChatRules, "blockedWords" | "linkDomains">;

type ChoiceKey = keyof typeof CHAT_RULE_CHOICES;
type NumberKey = keyof typeof CHAT_RULE_LIMITS;
type SwitchKey = keyof typeof CHAT_RULE_SWITCHES;
const CHOICE_KEYS = Object.keys(CHAT_RULE_CHOICES) as ChoiceKey[];
const NUMBER_KEYS = Object.keys(CHAT_RULE_LIMITS) as NumberKey[];
const SWITCH_KEYS = Object.keys(CHAT_RULE_SWITCHES) as SwitchKey[];

const WORD_MAX = 40;
const WORDS_MAX = 500;
const DOMAINS_MAX = 100;
const DOMAIN = /^(\*\.)?([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/;

/** "https://www.Example.com/path" → "www.example.com"; null when it is not a domain. */
export function cleanDomain(input: string): string | null {
  const host = input.trim().toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/[/?#:].*$/, "");
  return host.length >= 3 && host.length <= 120 && DOMAIN.test(host) ? host : null;
}

function wordList(raw: string): Parsed<string[]> {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const w of raw.split(/[\n,]+/).map((x) => x.trim()).filter(Boolean)) {
    if (w.length > WORD_MAX) return { ok: false, error: `"${w.slice(0, 20)}…": blocked words can be up to ${WORD_MAX} characters.` };
    if (seen.has(w.toLowerCase())) continue;
    seen.add(w.toLowerCase());
    out.push(w);
  }
  if (out.length > WORDS_MAX) return { ok: false, error: `Up to ${WORDS_MAX} blocked words.` };
  return { ok: true, values: out };
}

function domainList(raw: string): Parsed<string[]> {
  const out: string[] = [];
  for (const d of raw.split(/[\s,]+/).filter(Boolean)) {
    const clean = cleanDomain(d);
    if (!clean) return { ok: false, error: `"${d.slice(0, 60)}" is not a website address. Use one like example.com.` };
    if (!out.includes(clean)) out.push(clean);
  }
  if (out.length > DOMAINS_MAX) return { ok: false, error: `Up to ${DOMAINS_MAX} websites.` };
  return { ok: true, values: out };
}

/** Stored rules (any shape) → only the valid parts. A room's overrides are read with this. */
export function chatRulesPartOf(stored: unknown): Partial<ChatRules> {
  const s = rec(stored);
  const out: Partial<ChatRules> = {};
  const set = <K extends keyof ChatRules>(k: K, v: ChatRules[K]) => {
    out[k] = v;
  };
  if (Array.isArray(s.blockedWords)) set("blockedWords", s.blockedWords.filter((w): w is string => typeof w === "string"));
  if (Array.isArray(s.linkDomains)) set("linkDomains", s.linkDomains.filter((w): w is string => typeof w === "string"));
  for (const k of CHOICE_KEYS) if (typeof s[k] === "string" && Object.hasOwn(CHAT_RULE_CHOICES[k], s[k] as string)) set(k, s[k] as never);
  for (const k of NUMBER_KEYS) if (Number.isInteger(s[k]) && (s[k] as number) >= CHAT_RULE_LIMITS[k].min && (s[k] as number) <= CHAT_RULE_LIMITS[k].max) set(k, s[k] as number);
  for (const k of SWITCH_KEYS) if (typeof s[k] === "boolean") set(k, s[k] as boolean);
  return out;
}

/** The brand's stored rules → every rule, missing ones at their defaults. Links default to the site's own domain. */
export function chatRulesOf(stored: unknown, siteDomain: string | null = null): ChatRules {
  const own = cleanDomain(siteDomain ?? "");
  return { ...CHAT_RULE_DEFAULTS, linkDomains: own ? [own] : [], ...chatRulesPartOf(stored) };
}

/**
 * The chat rules form → rules. Field names: crWordsMode ("standard", "own", or "brand" for a room),
 * crWords, crWordAction, crLinks, crDomainsMode ("own" or "brand", rooms only), crDomains, crSlow,
 * crNewWait, crCaps, crDuplicates, crHoldAll, crReports, crThreshold, crDisplayNames, crPhotos,
 * crPhotoReview, crReplies. Yes/no rules are "on" or "off".
 *
 * Brand (partial false): every rule is returned, a missing one at its default (link sites: the
 * site's own domain). Room (partial true): "" or missing = use the brand's setting, left out.
 */
export function parseChatRules(form: FormLike, opts: { partial: true }): Parsed<Partial<ChatRules>>;
export function parseChatRules(form: FormLike, opts?: { partial?: false; siteDomain?: string | null }): Parsed<ChatRules>;
export function parseChatRules(form: FormLike, opts: { partial?: boolean; siteDomain?: string | null } = {}): Parsed<Partial<ChatRules>> {
  const partial = opts.partial === true;
  const out: Partial<ChatRules> = {};
  const set = <K extends keyof ChatRules>(k: K, v: ChatRules[K]) => {
    out[k] = v;
  };
  const field: Record<ChoiceKey | NumberKey | SwitchKey, string> = {
    wordAction: "crWordAction",
    links: "crLinks",
    caps: "crCaps",
    duplicates: "crDuplicates",
    photoReview: "crPhotoReview",
    slowSeconds: "crSlow",
    newViewerWaitSeconds: "crNewWait",
    reportThreshold: "crThreshold",
    holdAll: "crHoldAll",
    reports: "crReports",
    displayNames: "crDisplayNames",
    photos: "crPhotos",
    replies: "crReplies",
  };

  const wordsMode = str(form, "crWordsMode");
  if (wordsMode === "own") {
    const words = wordList(str(form, "crWords", 40_000));
    if (!words.ok) return words;
    set("blockedWords", words.values);
  }

  for (const k of CHOICE_KEYS) {
    const raw = str(form, field[k]);
    if (raw === "" || raw === "brand") {
      if (!partial) set(k, CHAT_RULE_DEFAULTS[k] as never);
      continue;
    }
    if (!Object.hasOwn(CHAT_RULE_CHOICES[k], raw)) return { ok: false, error: `${CHAT_RULE_CHOICE_TITLES[k]}: pick one of the choices.` };
    set(k, raw as never);
  }

  const domainsMode = partial ? str(form, "crDomainsMode") : "own";
  if (domainsMode === "own") {
    const raw = form.get("crDomains");
    if (typeof raw === "string") {
      const domains = domainList(raw.slice(0, 20_000));
      if (!domains.ok) return domains;
      set("linkDomains", domains.values);
    } else if (!partial) {
      const own = cleanDomain(opts.siteDomain ?? "");
      set("linkDomains", own ? [own] : []);
    }
  }

  for (const k of NUMBER_KEYS) {
    const raw = str(form, field[k], 10);
    const { min, max, label } = CHAT_RULE_LIMITS[k];
    if (raw === "") {
      if (!partial) set(k, CHAT_RULE_DEFAULTS[k]);
      continue;
    }
    const n = Number(raw);
    if (!/^\d+$/.test(raw) || n < min || n > max) return { ok: false, error: `${label}: a whole number from ${min} to ${max}.` };
    set(k, n);
  }

  for (const k of SWITCH_KEYS) {
    const raw = str(form, field[k]);
    if (raw === "on" || raw === "yes") set(k, true);
    else if (raw === "off" || raw === "no") set(k, false);
    else if (raw === "" || raw === "brand") {
      if (!partial) set(k, CHAT_RULE_DEFAULTS[k]);
    } else return { ok: false, error: `Pick on or off for "${CHAT_RULE_SWITCHES[k]}".` };
  }
  return { ok: true, values: out };
}

/** What an audit row keeps about chat rules: the settings, with lists as counts (never the words). */
export function chatRulesAudit(rules: Partial<ChatRules>): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(rules)) {
    if (k === "blockedWords" || k === "linkDomains") out[`${k}Count`] = Array.isArray(v) ? v.length : 0;
    else if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") out[k] = v;
  }
  if (!("blockedWords" in rules)) out.blockedWords = "standard";
  return out;
}

// Event chats -------------------------------------------------------------------------------------

/** Only Live + chat rooms give each event its own chat: an Evergreen recording has no single live event. */
export const MODE_HAS_EVENT_CHATS: Record<RoomMode, boolean> = Object.fromEntries(ROOM_MODES.map((mode) => [mode, mode === "LIVE_CHAT"])) as Record<RoomMode, boolean>;

export const EVENT_CHAT_AFTER = ["close", "keep", "keepThenRemove", "remove"] as const;
export type EventChatAfter = (typeof EVENT_CHAT_AFTER)[number];
export const EVENT_CHAT_AFTER_LABELS: Record<EventChatAfter, [string, string]> = {
  close: ["Close it", "Viewers can still read it, but no one can post."],
  keep: ["Keep it in a Community room", "It moves to a Community room's channel list with its whole history."],
  keepThenRemove: ["Keep it for a while, then remove it", "It moves to a Community room and drops off after some days."],
  remove: ["Remove it", "It disappears when the event ends."],
};
export const EVENT_CHAT_NAME = "{date} · {title}";

export type EventChats = {
  perEvent: boolean;
  name: string;
  after: EventChatAfter;
  communityRoomId: string | null;
  removeAfterDays: number;
  closeOnEnd: boolean;
  signedUpOnly: boolean;
};

export function eventChatsOf(stored: unknown): EventChats {
  const s = rec(stored);
  const days = Number(s.removeAfterDays);
  return {
    perEvent: s.perEvent === true,
    name: typeof s.name === "string" && s.name.trim() ? s.name : EVENT_CHAT_NAME,
    after: (EVENT_CHAT_AFTER as readonly unknown[]).includes(s.after) ? (s.after as EventChatAfter) : "close",
    communityRoomId: typeof s.communityRoomId === "string" && s.communityRoomId ? s.communityRoomId : null,
    removeAfterDays: Number.isInteger(days) && days >= 1 && days <= 365 ? days : 7,
    closeOnEnd: s.closeOnEnd !== false,
    signedUpOnly: s.signedUpOnly === true,
  };
}

/**
 * The event chats form: ecPerEvent, ecName, ecAfter, ecCommunity (one of the brand's Community
 * rooms), ecRemoveDays (1–365), ecCloseOnEnd, ecSignedUpOnly. Keeping a chat needs a Community room.
 */
export function parseEventChats(form: FormLike, communityRoomIds: readonly string[]): Parsed<EventChats> {
  const on = (key: string) => str(form, key) === "on";
  const name = str(form, "ecName", 81) || EVENT_CHAT_NAME;
  if (name.length > 80) return { ok: false, error: "Chat name: up to 80 characters." };
  const after = (str(form, "ecAfter") || "close") as EventChatAfter;
  if (!EVENT_CHAT_AFTER.includes(after)) return { ok: false, error: "Pick what happens to the chat after the event." };
  const communityRoomId = str(form, "ecCommunity", 64) || null;
  if (communityRoomId && !communityRoomIds.includes(communityRoomId)) return { ok: false, error: "Pick one of this brand's Community rooms." };
  if ((after === "keep" || after === "keepThenRemove") && !communityRoomId) return { ok: false, error: "Pick the Community room that keeps the chats." };
  const daysRaw = str(form, "ecRemoveDays", 6);
  const removeAfterDays = daysRaw === "" ? 7 : Number(daysRaw);
  if (!/^\d*$/.test(daysRaw) || !Number.isInteger(removeAfterDays) || removeAfterDays < 1 || removeAfterDays > 365) return { ok: false, error: "Remove after: a whole number of days from 1 to 365." };
  return {
    ok: true,
    values: { perEvent: on("ecPerEvent"), name, after, communityRoomId, removeAfterDays, closeOnEnd: on("ecCloseOnEnd"), signedUpOnly: on("ecSignedUpOnly") },
  };
}

/** Event chat settings for the admin API: no Community room is left out (never null). */
export function eventChatsApiBody(e: EventChats): Record<string, unknown> {
  const { communityRoomId, ...rest } = e;
  return communityRoomId ? { ...rest, communityRoomId } : rest;
}

export type EventChatStatus = "live" | "open" | "closed" | "kept" | "removed";
export const EVENT_CHAT_STATUS_LABELS: Record<EventChatStatus, string> = { live: "Live now", open: "Open", closed: "Closed", kept: "Kept in Community", removed: "Removed" };
export const EVENT_CHAT_ACTIONS = ["keep", "close", "reopen", "remove"] as const;
export type EventChatAction = (typeof EVENT_CHAT_ACTIONS)[number];
export const EVENT_CHAT_ACTION_LABELS: Record<EventChatAction, string> = { keep: "Keep in Community", close: "Close", reopen: "Reopen", remove: "Remove" };

/** The buttons an event chat shows for its status. Keeping needs a Community room in the room's settings. */
export function eventChatButtons(status: EventChatStatus, canKeep: boolean): EventChatAction[] {
  const out: EventChatAction[] = [];
  if (canKeep && status !== "kept" && status !== "removed") out.push("keep");
  if (status === "live" || status === "open" || status === "kept") out.push("close");
  if (status === "closed" || status === "removed") out.push("reopen");
  if (status !== "removed") out.push("remove");
  return out;
}

// Bots --------------------------------------------------------------------------------------------

/** A bot's name as viewers see it on its posts: 2–40 characters. */
export function parseBotForm(form: FormLike): Parsed<{ name: string }> {
  const name = str(form, "name", 41);
  if (name.length < 2 || name.length > 40) return { ok: false, error: "Give the bot a name of 2 to 40 characters." };
  return { ok: true, values: { name } };
}

/** Channel bot ticks (botIds), only this brand's bots. */
export function parseChannelBots(form: FormLike, brandBotIds: readonly string[]): Parsed<string[]> {
  const picked = strings(form, "botIds");
  if (picked.some((id) => !brandBotIds.includes(id))) return { ok: false, error: "Pick this brand's bots only." };
  return { ok: true, values: picked };
}
