import { roomsAt } from "./rooms";

/**
 * Live Rooms user badges and the admin chat log: pure parsing and display helpers (no I/O).
 * Badges live in Webinar Rooms per brand (brandRef = the PubCommand brand id). A badge is earned
 * by owning a product (PRODUCT: Publication Setup publication ids, the same ids a website member's
 * access holds), by being a paying member (PAID) or by hand (MANUAL: website member ids).
 */

type FormLike = { get(key: string): unknown; getAll?(key: string): unknown[] };
type Parsed<T> = { ok: true; values: T } | { ok: false; error: string };

function str(form: FormLike, key: string, max = 2000): string {
  const v = form.get(key);
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

function strings(form: FormLike, key: string): string[] {
  const all = form.getAll ? form.getAll(key) : [form.get(key)];
  return [...new Set(all.filter((v): v is string => typeof v === "string").map((v) => v.trim()).filter(Boolean))];
}

// Badges -----------------------------------------------------------------------------------------

export const BADGE_RULES = ["PRODUCT", "PAID", "MANUAL"] as const;
export type BadgeRule = (typeof BADGE_RULES)[number];
export const BADGE_RULE_LABELS: Record<BadgeRule, [string, string]> = {
  PRODUCT: ["Owns a product", "People who own any of the publications you pick."],
  PAID: ["Paying member", "Anyone with a paid membership."],
  MANUAL: ["Given by hand", "Only the website members you pick."],
};
export const BADGE_NAME_MAX = 24;
export const BADGE_ICON_MAX = 8;
export const BADGE_DEFAULT_COLOR = "#C49A4E";
/** Webinar Rooms takes up to 50 publications and 5000 members per badge. */
export const BADGE_MAX_PUBLICATIONS = 50;
export const BADGE_MAX_MEMBERS = 5000;

export type BadgeFormValues = {
  name: string;
  color: string;
  icon: string;
  rule: BadgeRule;
  publicationIds: string[];
  memberIds: string[];
  showInChat: boolean;
  sortOrder: number;
};

/**
 * The badge form. Only the brand's publications and the brand's website members are accepted
 * (the caller passes the allowed ids). The other rule's list is sent empty, so a badge never
 * keeps people from a rule it no longer uses.
 */
export function parseBadgeForm(form: FormLike, allowed: { publicationIds: readonly string[]; memberIds: readonly string[] }): Parsed<BadgeFormValues> {
  const name = str(form, "name", BADGE_NAME_MAX + 1);
  if (!name) return { ok: false, error: "Give the badge a name." };
  if (name.length > BADGE_NAME_MAX) return { ok: false, error: `Badge names are up to ${BADGE_NAME_MAX} characters.` };
  const color = badgeColor(str(form, "color", 10));
  if (!color) return { ok: false, error: "Pick a color (#RRGGBB)." };
  const icon = str(form, "icon", 40);
  // Webinar Rooms counts UTF-16 units: most emoji are 2, flags and skin tones more.
  if (icon.length > BADGE_ICON_MAX) return { ok: false, error: "The icon is one emoji (up to 8 characters)." };
  const rule = str(form, "rule") as BadgeRule;
  if (!BADGE_RULES.includes(rule)) return { ok: false, error: "Pick who gets the badge." };
  const publicationIds = rule === "PRODUCT" ? strings(form, "publicationIds") : [];
  if (publicationIds.some((id) => !allowed.publicationIds.includes(id))) return { ok: false, error: "Pick this brand's publications only." };
  if (rule === "PRODUCT" && publicationIds.length === 0) return { ok: false, error: "Pick at least one publication." };
  if (publicationIds.length > BADGE_MAX_PUBLICATIONS) return { ok: false, error: `Pick up to ${BADGE_MAX_PUBLICATIONS} publications.` };
  const memberIds = rule === "MANUAL" ? strings(form, "memberIds") : [];
  if (memberIds.some((id) => !allowed.memberIds.includes(id))) return { ok: false, error: "Pick this brand's website members only." };
  if (memberIds.length > BADGE_MAX_MEMBERS) return { ok: false, error: `A badge can go to up to ${BADGE_MAX_MEMBERS} members.` };
  const orderRaw = str(form, "sortOrder", 10);
  const sortOrder = orderRaw ? Number(orderRaw) : 0;
  if (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 1000) return { ok: false, error: "Order is a whole number from 0 to 1000." };
  const showInChat = form.get("showInChat") === "on" || form.get("showInChat") === "yes";
  return { ok: true, values: { name, color, icon, rule, publicationIds, memberIds, showInChat, sortOrder } };
}

/** #rrggbb (Webinar Rooms wants six digits), or null. */
export function badgeColor(input: string | null | undefined): string | null {
  const raw = String(input ?? "").trim().replace(/^#/, "").toLowerCase();
  if (/^[0-9a-f]{6}$/.test(raw)) return `#${raw}`;
  if (/^[0-9a-f]{3}$/.test(raw)) return `#${raw.split("").map((c) => c + c).join("")}`;
  return null;
}

/**
 * The Webinar Rooms body for a badge. A new badge leaves empty parts out (Rooms fills its
 * defaults); a change sends every part, so an icon or a list can be cleared. Never null.
 */
export function badgeApiBody(values: BadgeFormValues, mode: "create" | "update"): Record<string, unknown> {
  const body: Record<string, unknown> = { name: values.name, color: values.color, rule: values.rule, showInChat: values.showInChat, sortOrder: values.sortOrder };
  if (mode === "update" || values.icon) body.icon = values.icon;
  if (mode === "update" || values.publicationIds.length) body.publicationIds = values.publicationIds;
  if (mode === "update" || values.memberIds.length) body.memberIds = values.memberIds;
  return body;
}

/** Audit metadata for a badge: counts only, never member ids or contact details. */
export function badgeAudit(values: BadgeFormValues): Record<string, string | number | boolean> {
  return { rule: values.rule, publications: values.publicationIds.length, members: values.memberIds.length, showInChat: values.showInChat };
}

/** One line about who gets a badge. */
export function badgeRuleSummary(badge: { rule: BadgeRule; publicationIds: string[]; memberIds: string[] }, publicationName: (id: string) => string | null): string {
  if (badge.rule === "PAID") return "Every paying member";
  if (badge.rule === "MANUAL") return `${badge.memberIds.length} member${badge.memberIds.length === 1 ? "" : "s"} given it by hand`;
  const names = badge.publicationIds.map(publicationName).filter((n): n is string => !!n);
  const missing = badge.publicationIds.length - names.length;
  const list = names.length ? names.join(", ") : "no publications";
  return `Owners of ${list}${missing ? ` (+${missing} no longer in Publication Setup)` : ""}`;
}

/** Website member ids are uuids: anything else never reaches the database. */
export function memberIdsOf(ids: readonly string[]): string[] {
  return ids.filter((id) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id));
}

// The chat log -----------------------------------------------------------------------------------

export type ChatRole = "MODERATOR" | "HOST" | "ADMIN" | "EXPERT" | "BOT";
export const CHAT_ROLE_LABELS: Record<ChatRole, string> = { MODERATOR: "Moderator", HOST: "Host", ADMIN: "Admin", EXPERT: "Guest expert", BOT: "Bot" };
export const HELD_REASON_LABELS: Record<string, string> = { word: "a blocked word", link: "a link", all: "approval", reports: "reports" };

/** The tag next to a name, as the room chat shows it: the staff label, the role, "Host" for older staff posts, or none. */
export function messageTag(m: { role?: string | null; roleLabel?: string | null; staff?: boolean }): string | null {
  const label = (m.roleLabel ?? "").trim();
  if (m.role) return label || CHAT_ROLE_LABELS[m.role as ChatRole] || "Staff";
  if (label) return label;
  return m.staff ? "Host" : null;
}

/** Up to two initials, as the room chat draws them when there is no picture. */
export function chatInitials(name: string): string {
  return (
    name
      .split(/[\s.'-]+/)
      .filter(Boolean)
      .map((w) => w[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || "?"
  );
}

/** A picture link from Webinar Rooms: site-relative paths are served by Rooms itself; only http(s). */
export function roomsImageUrl(url: string | null | undefined, publicUrl: string): string | null {
  const u = (url ?? "").trim();
  if (!u) return null;
  if (/^\/[\w./-]+$/.test(u)) return roomsAt(publicUrl, u);
  return /^https?:\/\//i.test(u) ? u : null;
}

/** A channel's name in the log: the room's moderator chat (kind STAFF) is "Moderator chat". */
export function channelLabel(channel: { name: string; kind?: string | null }): string {
  return channel.kind === "STAFF" ? "Moderator chat" : channel.name;
}

export type LogChannel = { id: string; name: string; kind?: string | null; pinnedMessageId?: string | null };

/**
 * The channels the log can show, in the chat's order: the room's channels, then its event chats,
 * then the moderator chat. Webinar Rooms lists only ordinary channels and event chats, so messages
 * in any other channel of the room are the moderator chat (STAFF) and are shown as one.
 */
export function logChannels(channels: readonly LogChannel[], eventChats: readonly LogChannel[], messages: readonly { channelId: string }[]): LogChannel[] {
  const out: LogChannel[] = [...channels, ...eventChats.map((c) => ({ ...c, kind: c.kind ?? "EVENT" }))];
  const known = new Set(out.map((c) => c.id));
  const unknown = [...new Set(messages.map((m) => m.channelId).filter((id) => !known.has(id)))];
  for (const id of unknown) out.push({ id, name: "Moderator chat", kind: "STAFF", pinnedMessageId: null });
  return out;
}

/**
 * One channel's log, oldest first like the room chat (Webinar Rooms sends newest first), and its
 * pinned message (also kept in the list where it was posted).
 */
export function chatLogView<M extends { id: string; channelId: string; createdAt: string }>(messages: readonly M[], channel: LogChannel | null): { messages: M[]; pinned: M | null } {
  const mine = channel ? messages.filter((m) => m.channelId === channel.id) : [...messages];
  const sorted = mine.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  const pinned = channel?.pinnedMessageId ? (sorted.find((m) => m.id === channel.pinnedMessageId) ?? null) : null;
  return { messages: sorted, pinned };
}

/** The badges to draw next to a message: known, shown-in-chat badges only, in the message's order. */
export function messageBadges<B extends { id: string; showInChat: boolean }>(badgeIds: readonly string[] | null | undefined, badges: readonly B[]): B[] {
  const byId = new Map(badges.map((b) => [b.id, b]));
  return (badgeIds ?? []).map((id) => byId.get(id)).filter((b): b is B => !!b && b.showInChat);
}

// The room's question box ------------------------------------------------------------------------

export const QUESTION_TITLE_MAX = 80;
export const QUESTION_TEXT_MAX = 300;
export const QUESTION_TITLE_DEFAULT = "Ask A Question!";
