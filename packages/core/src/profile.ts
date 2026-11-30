/**
 * Profile rules for "Your settings" (app.<root>/account): position, social links, the profile
 * picture and initials. Pure: callers load and save.
 */

export const POSITION_MAX_LENGTH = 80;

/** Trims and collapses spaces. Empty means "no position". */
export function cleanPosition(value: string): { position: string | null; error: string | null } {
  const position = value.trim().replace(/\s+/g, " ");
  if (position.length > POSITION_MAX_LENGTH) return { position: null, error: `Enter a shorter position (up to ${POSITION_MAX_LENGTH} characters).` };
  return { position: position.length > 0 ? position : null, error: null };
}

export type SocialKey = "x" | "linkedin" | "facebook" | "instagram" | "youtube" | "website";
export type ProfileSocials = Partial<Record<SocialKey, string>>;

/** The social fields, in the order the settings page shows them. `hosts` are the sites a link may point to; a bare handle is turned into a link. */
export const SOCIAL_FIELDS: readonly { key: SocialKey; label: string; placeholder: string; hosts: readonly string[]; handleUrl: ((handle: string) => string) | null }[] = [
  { key: "x", label: "X (Twitter)", placeholder: "@handle or link", hosts: ["x.com", "twitter.com"], handleUrl: (h) => `https://x.com/${h}` },
  { key: "linkedin", label: "LinkedIn", placeholder: "Profile link or handle", hosts: ["linkedin.com"], handleUrl: (h) => `https://www.linkedin.com/in/${h}` },
  { key: "facebook", label: "Facebook", placeholder: "Profile link or handle", hosts: ["facebook.com", "fb.com"], handleUrl: (h) => `https://www.facebook.com/${h}` },
  { key: "instagram", label: "Instagram", placeholder: "@handle or link", hosts: ["instagram.com"], handleUrl: (h) => `https://www.instagram.com/${h}` },
  { key: "youtube", label: "YouTube", placeholder: "@channel or link", hosts: ["youtube.com", "youtu.be"], handleUrl: (h) => `https://www.youtube.com/@${h}` },
  { key: "website", label: "Website", placeholder: "https://…", hosts: [], handleUrl: null },
];

const SOCIAL_MAX_LENGTH = 300;
const HANDLE = /^@?([A-Za-z0-9._-]{1,100})$/;

function hostMatches(host: string, allowed: readonly string[]): boolean {
  const bare = host.toLowerCase().replace(/^www\.|^m\./, "");
  return allowed.some((item) => bare === item || bare.endsWith(`.${item}`));
}

/** One social value: a link on the right site (https only), or a handle. Empty means none. */
export function cleanSocialValue(key: SocialKey, raw: string): { value: string | null; error: string | null } {
  const field = SOCIAL_FIELDS.find((item) => item.key === key);
  if (!field) return { value: null, error: "Unknown link." };
  const text = raw.trim();
  if (!text) return { value: null, error: null };
  if (text.length > SOCIAL_MAX_LENGTH) return { value: null, error: `${field.label}: that link is too long.` };
  const handle = field.handleUrl ? HANDLE.exec(text) : null;
  if (handle && field.handleUrl) return { value: field.handleUrl(handle[1]!), error: null };
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return { value: null, error: `${field.label}: enter a link${field.handleUrl ? " or a handle" : ""}.` };
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return { value: null, error: `${field.label}: use an https:// link.` };
  if (url.username || url.password) return { value: null, error: `${field.label}: enter a plain link.` };
  if (!url.hostname.includes(".")) return { value: null, error: `${field.label}: enter a full link.` };
  if (field.hosts.length > 0 && !hostMatches(url.hostname, field.hosts)) {
    return { value: null, error: `${field.label}: use a ${field.hosts[0]} link.` };
  }
  url.protocol = "https:";
  return { value: url.toString(), error: null };
}

/** Every social field from a form (or stored JSON). The first problem is returned as `error`. */
export function cleanProfileSocials(input: Partial<Record<string, unknown>>): { socials: ProfileSocials; error: string | null } {
  const socials: ProfileSocials = {};
  for (const field of SOCIAL_FIELDS) {
    const raw = input[field.key];
    if (typeof raw !== "string") continue;
    const cleaned = cleanSocialValue(field.key, raw);
    if (cleaned.error) return { socials: {}, error: cleaned.error };
    if (cleaned.value) socials[field.key] = cleaned.value;
  }
  return { socials, error: null };
}

/** Stored JSON → socials, dropping anything that is not a valid link (never trusts the column). */
export function readProfileSocials(value: unknown): ProfileSocials {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: ProfileSocials = {};
  for (const field of SOCIAL_FIELDS) {
    const raw = (value as Record<string, unknown>)[field.key];
    if (typeof raw !== "string") continue;
    const cleaned = cleanSocialValue(field.key, raw);
    if (cleaned.value) out[field.key] = cleaned.value;
  }
  return out;
}

// Profile picture -------------------------------------------------------------

/** The browser crops to a square of this size before uploading. */
export const AVATAR_SIZE = 256;
export const AVATAR_MAX_BYTES = 512 * 1024;
export const AVATAR_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
export type AvatarMime = (typeof AVATAR_TYPES)[number];

/** The image type from its first bytes (never trusts the file name or the browser's type). */
export function sniffAvatar(bytes: Uint8Array): AvatarMime | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP") return "image/webp";
  return null;
}

/** Why an upload is refused, or null when it is fine. */
export function avatarProblem(bytes: Uint8Array): string | null {
  if (bytes.length === 0) return "Choose a picture to upload.";
  if (bytes.length > AVATAR_MAX_BYTES) return "Pictures can be 512 KB at most.";
  if (!sniffAvatar(bytes)) return "Upload a PNG, JPEG or WebP picture.";
  return null;
}

/** One or two letters for the picture placeholder: from the name, else the email. */
export function profileInitials(name: string | null | undefined, email?: string | null): string {
  const words = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) return `${firstLetter(words[0]!)}${firstLetter(words[words.length - 1]!)}`.toUpperCase();
  if (words.length === 1) return firstLetter(words[0]!).toUpperCase();
  const local = (email ?? "").split("@")[0] ?? "";
  return local ? firstLetter(local).toUpperCase() : "?";
}

function firstLetter(word: string): string {
  return Array.from(word)[0] ?? "";
}

/** The primary organization to keep: the chosen one when it is still one of the person's organizations, else none. */
export function primaryOrganizationFor(chosen: string | null | undefined, memberOrganizationIds: readonly string[]): string | null {
  return chosen && memberOrganizationIds.includes(chosen) ? chosen : null;
}
