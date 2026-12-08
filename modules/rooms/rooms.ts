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
/** Modes the viewer app can show today; the others show a "being built" panel. */
export const MODE_READY: Record<RoomMode, boolean> = { LIVE_ONLY: true, LIVE_CHAT: true, EVERGREEN: false, COMMUNITY: false };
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

export const CTA_KINDS = ["BANNER", "PINNED", "POPUP", "HIGHLIGHT"] as const;
export type CtaKind = (typeof CTA_KINDS)[number];
export const CTA_KIND_LABELS: Record<CtaKind, string> = { BANNER: "Banner", PINNED: "Pinned note", POPUP: "Pop-up", HIGHLIGHT: "Highlight" };

export const CTA_TRIGGERS = ["MANUAL", "AT_MINUTE", "AT_TIME", "WATCHED_MINUTES"] as const;
export type CtaTrigger = (typeof CTA_TRIGGERS)[number];
export const CTA_TRIGGER_LABELS: Record<CtaTrigger, string> = {
  MANUAL: "By hand",
  AT_MINUTE: "Minutes into the show",
  AT_TIME: "At a clock time",
  WATCHED_MINUTES: "After a viewer watched N minutes",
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
  questionsEnabled: boolean;
  offlineMessage: string;
};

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
};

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
    },
  };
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

// Links ----------------------------------------------------------------------------------------

export function roomUrl(base: string, slug: string): string {
  return `${base.replace(/\/+$/, "")}/r/${encodeURIComponent(slug)}`;
}

/** Seconds as "12m 05s". */
export function formatWatch(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const m = Math.floor(s / 60);
  return m ? `${m}m ${String(s % 60).padStart(2, "0")}s` : `${s}s`;
}
