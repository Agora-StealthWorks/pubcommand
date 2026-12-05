/**
 * Content restrictions: who a calendar item's content is for ("Unlimited", "Pro", or both). Each brand has its own
 * editable list (calendar_content_restrictions, Settings → Calendar → Content restrictions); an item picks several
 * by id (calendar_issue_restrictions). Pure helpers, shared by the pages, the saves and the agent tools.
 */

/** The list every brand starts with. Choosing both is "Unlimited and Pro". */
export const DEFAULT_RESTRICTIONS = ["Unlimited", "Pro"] as const;

/** A brand's list holds up to this many live entries. */
export const MAX_RESTRICTIONS = 40;

export type RestrictionEntry = { id: string; name: string; sortOrder: number; deletedAt: Date | string | null };

/** A typed name, trimmed, inner spaces collapsed, at most 60 characters. "" when empty. */
export function cleanRestrictionName(value: unknown): string {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
}

const key = (value: string) => cleanRestrictionName(value).toLowerCase();

/** The entry with this name (case and spacing ignored), live or removed. */
export function findByName<T extends RestrictionEntry>(list: T[], name: string): T | undefined {
  const k = key(name);
  return k ? list.find((r) => key(r.name) === k) : undefined;
}

/** Live entries in list order. */
export function liveRestrictions<T extends RestrictionEntry>(list: T[]): T[] {
  return list.filter((r) => !r.deletedAt).sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
}

/**
 * Names or ids → restriction ids, against the brand's list. A live entry matches by id or name; a removed entry only
 * when the item already has it (`current`), so an item keeps its history but nobody adds a removed one. Anything else
 * is returned in `unknown` (never created).
 */
export function resolveRestrictions(values: unknown[], list: RestrictionEntry[], current: string[] = []): { ids: string[]; unknown: string[] } {
  const ids: string[] = [];
  const unknown: string[] = [];
  const kept = new Set(current);
  for (const raw of values) {
    const value = typeof raw === "string" ? raw.trim() : "";
    if (!value) continue;
    const lower = value.toLowerCase();
    const usable = list.filter((r) => !r.deletedAt || kept.has(r.id));
    const hit = usable.find((r) => r.id === lower) ?? findByName(usable, value);
    if (!hit) unknown.push(value);
    else if (!ids.includes(hit.id)) ids.push(hit.id);
  }
  return { ids, unknown };
}

/** Ids → names in list order (for labels and agent answers). */
export function restrictionNames(ids: string[], list: RestrictionEntry[]): string[] {
  const wanted = new Set(ids);
  return list
    .filter((r) => wanted.has(r.id))
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
    .map((r) => r.name);
}

/** "Unlimited", "Unlimited and Pro", "Unlimited, Pro and Free". */
export function restrictionPhrase(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** Move one entry up (-1) or down (+1) among the live ones; returns the ids in their new order. */
export function moveRestriction(liveIds: string[], id: string, by: -1 | 1): string[] {
  const at = liveIds.indexOf(id);
  const to = at + by;
  if (at < 0 || to < 0 || to >= liveIds.length) return liveIds;
  const next = [...liveIds];
  [next[at], next[to]] = [next[to]!, next[at]!];
  return next;
}
