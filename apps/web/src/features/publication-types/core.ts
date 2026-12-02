/**
 * Publication types (Front-end, Back-end, Pro…): the one site-wide list (publication_types), edited in Console →
 * Admin Settings → Publication types. A registry publication (ispy_publications.funnel) stores a type's key; every
 * picker, label, Brain note and the wiki read the list. Pure: no database (that is store.ts).
 *
 * The Promo Model keeps its two groups (front_end / back_end). A type says how its promos are graded:
 * - "front_end" / "back_end": graded with that group (Front-end, Back-end);
 * - "own": its own group (Pro). Promos of the type are compared only with each other. The model cannot grade a third
 *   group yet (its pull ranks come from Reporting's FRONTEND / BACKEND sales rows and its trained model has two
 *   buckets), so these promos are not graded yet and are never counted as front-end or back-end;
 * - "none": not graded.
 */
import type { PromoBucket } from "../promo-model/view-types";

export type ModelGroup = "front_end" | "back_end" | "own" | "none";
export const MODEL_GROUPS: readonly ModelGroup[] = ["front_end", "back_end", "own", "none"];
export const MODEL_GROUP_LABEL: Record<ModelGroup, string> = {
  front_end: "Front-end",
  back_end: "Back-end",
  own: "Separate (not graded yet)",
  none: "Never graded",
};

export type PublicationType = {
  key: string;
  label: string;
  modelGroup: ModelGroup;
  position: number;
  archivedAt: Date | null;
};

/** The seeded list (migration 20261202150000_publication_types): used before the table is read and in tests. */
export const DEFAULT_PUBLICATION_TYPES: readonly PublicationType[] = [
  { key: "front_end", label: "Front-end", modelGroup: "front_end", position: 0, archivedAt: null },
  { key: "back_end", label: "Back-end", modelGroup: "back_end", position: 1, archivedAt: null },
  { key: "pro", label: "Pro", modelGroup: "own", position: 2, archivedAt: null },
];

export const asModelGroup = (value: unknown): ModelGroup | null => ((MODEL_GROUPS as readonly unknown[]).includes(value) ? (value as ModelGroup) : null);

/** The list in its order (position, then label). */
export function sortTypes<T extends Pick<PublicationType, "position" | "label">>(types: readonly T[]): T[] {
  return [...types].sort((a, b) => a.position - b.position || a.label.localeCompare(b.label));
}

/** The types a picker offers: live ones, plus `current` when the record already has an archived one. */
export function pickerTypes(types: readonly PublicationType[], current?: string | null): PublicationType[] {
  return sortTypes(types.filter((t) => !t.archivedAt || t.key === current));
}

export const typeOf = (types: readonly PublicationType[], key: string | null | undefined): PublicationType | null => (key ? types.find((t) => t.key === key) ?? null : null);

/** A key's label; an unknown key reads as itself in words ("high_ticket" → "High ticket"), no key as "—". */
export function typeLabel(types: readonly PublicationType[], key: string | null | undefined): string {
  if (!key) return "—";
  const t = typeOf(types, key);
  if (t) return t.label;
  const words = key.replace(/_/g, " ").trim();
  return words ? words[0].toUpperCase() + words.slice(1) : "—";
}

/** The Promo Model bucket a type's promos are graded in: front_end / back_end, else null (own group, not graded, unknown). */
export function modelBucketOf(types: readonly PublicationType[], key: string | null | undefined): PromoBucket | null {
  const group = typeOf(types, key)?.modelGroup;
  return group === "front_end" || group === "back_end" ? group : null;
}

/** True when a type's promos must not be graded in front-end or back-end (its own group, or not graded). */
export function isUngradedType(types: readonly PublicationType[], key: string | null | undefined): boolean {
  const group = typeOf(types, key)?.modelGroup;
  return group === "own" || group === "none";
}

/** Why a promo of this type has no grade, for the UI ("Not graded yet: the Promo Model grades only Front-end and Back-end promos."), else null. */
export function ungradedReason(types: readonly PublicationType[], key: string | null | undefined): string | null {
  const t = typeOf(types, key);
  if (!t) return null;
  if (t.modelGroup === "own") return "Not graded yet: the Promo Model grades only Front-end and Back-end promos.";
  if (t.modelGroup === "none") return `Not graded: ${t.label} publications are not graded by the Promo Model.`;
  return null;
}

/**
 * A submitted type (form value or agent argument): a live key, or the label of a live type (any case), else null.
 * `current` (the record's stored key) stays valid even when archived, so saving a form does not drop it.
 * Empty input means "no type" and returns { key: null }. Unknown text is { error }.
 */
export function parseTypeInput(types: readonly PublicationType[], value: unknown, current?: string | null): { key: string | null } | { error: string } {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) return { key: null };
  const offered = pickerTypes(types, current);
  const lower = text.toLowerCase();
  const hit = offered.find((t) => t.key === text) ?? offered.find((t) => t.label.toLowerCase() === lower || t.key === lower.replace(/[^a-z0-9]+/g, "_"));
  if (hit) return { key: hit.key };
  return { error: `"${text}" is not a publication type. Use one of: ${offered.map((t) => t.label).join(", ")}.` };
}

/** A new type's key from its label: "Pro Plus" → "pro_plus" (lower case letters, digits and _, starting with a letter). */
export function keyFromLabel(label: string): string {
  const slug = label
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^[^a-z]+/, "")
    .replace(/_+$/, "")
    .slice(0, 40)
    .replace(/_+$/, "");
  return slug;
}

export const KEY_PATTERN = /^[a-z][a-z0-9_]{0,39}$/;

/** A type label: trimmed, 1–60 characters. */
export function cleanLabel(value: unknown): string | null {
  const text = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  return text && text.length <= 60 ? text : null;
}

/** The new order after moving `key` up (-1) or down (+1); unchanged at either end. */
export function moveKey(types: readonly Pick<PublicationType, "key" | "position" | "label">[], key: string, direction: -1 | 1): string[] {
  const keys = sortTypes(types).map((t) => t.key);
  const at = keys.indexOf(key);
  const to = at + direction;
  if (at < 0 || to < 0 || to >= keys.length) return keys;
  [keys[at], keys[to]] = [keys[to], keys[at]];
  return keys;
}
