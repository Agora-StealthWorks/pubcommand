/**
 * Website members' public chat profile (Live Rooms): display name rules and name splitting.
 * Plain data code (no database) so it is shared by the Website API, the members account page and tests.
 */

export const DISPLAY_NAME_MIN = 2;
export const DISPLAY_NAME_MAX = 30;
/** A display name can be changed once in this window. */
export const DISPLAY_NAME_WAIT_MS = 24 * 60 * 60 * 1000;
export const AVATAR_MAX_BYTES = 2 * 1024 * 1024;
export const AVATAR_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

const DISPLAY_NAME_RE = /^[\p{L}\p{N} .'-]+$/u;
/** Words a viewer's name may not contain anywhere (spaces and punctuation ignored). */
const RESERVED_ANYWHERE = ["admin", "moderator", "support", "staff"];
/** Short words reserved only as a whole word ("Mod Squad" is refused, "Modern Mike" is not). */
const RESERVED_WORDS = ["mod", "host"];

export type DisplayNameProblem = "display_name_invalid" | "display_name_reserved";

const compact = (value: string) => value.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]/gu, "");

/** Spaces tidied: trimmed, runs of spaces made one. */
export function tidyDisplayName(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

/** Why a display name can't be used, or null. `reserved` holds the site and brand names. */
export function displayNameProblem(value: string, reserved: string[] = []): DisplayNameProblem | null {
  const name = tidyDisplayName(value);
  if ([...name].length < DISPLAY_NAME_MIN || [...name].length > DISPLAY_NAME_MAX || !DISPLAY_NAME_RE.test(name)) return "display_name_invalid";
  const flat = compact(name);
  const words = name.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  if (RESERVED_ANYWHERE.some((word) => flat.includes(word))) return "display_name_reserved";
  if (RESERVED_WORDS.some((word) => words.includes(word))) return "display_name_reserved";
  for (const owner of reserved) {
    const own = compact(owner);
    if (own.length >= 3 && flat.includes(own)) return "display_name_reserved";
  }
  return null;
}

/** When the next display name change is allowed, or null if it is allowed now. */
export function displayNameRetryAt(changedAt: Date | null, now = new Date()): Date | null {
  if (!changedAt) return null;
  const next = new Date(changedAt.getTime() + DISPLAY_NAME_WAIT_MS);
  return next > now ? next : null;
}

/** A member's one `name` field as first and last name: the first word, then the rest. */
export function splitName(name: string): { firstName: string; lastName: string } {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return { firstName: parts[0] ?? "", lastName: parts.slice(1).join(" ") };
}

/** The name rooms show when there is no display name: first name and last initial ("Jane D."). */
export function defaultDisplayName(name: string): string {
  const { firstName, lastName } = splitName(name);
  return lastName ? `${firstName} ${[...lastName][0]!.toUpperCase()}.` : firstName;
}

export function cleanAvatarColor(value: unknown): string | null | undefined {
  if (value === null || value === "") return null;
  if (typeof value !== "string") return undefined;
  return /^#[0-9a-f]{6}$/i.test(value.trim()) ? value.trim().toLowerCase() : undefined;
}

export const DISPLAY_NAME_ERRORS: Record<string, string> = {
  display_name_invalid: `Use ${DISPLAY_NAME_MIN}–${DISPLAY_NAME_MAX} letters, numbers, spaces, dots, apostrophes or dashes.`,
  display_name_reserved: "That name can't be used. Pick another.",
  display_name_wait: "You can change your display name once a day.",
  avatar_type: "Use a JPG, PNG or WebP picture.",
  avatar_size: "Use a picture of 2 MB or less.",
  color: "Pick a colour.",
  name_invalid: "Use up to 60 characters for each name.",
  not_found: "Sign in again, then try once more.",
};
