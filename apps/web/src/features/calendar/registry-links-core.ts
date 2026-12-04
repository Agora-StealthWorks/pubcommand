import { normalizeName } from "../promo-model/registry-core";

/**
 * Calendar events and issues link the Publications registry by id (docs/DATA-MODEL.md "Calendar events and issues").
 * Pure rules shared by the forms' saves, the AI calendar tools and the Needs linking review list:
 * - only the organization's own registry records (the `CalendarRegistry` a caller loaded) are accepted, plus the ones
 *   the record already links (so a save never drops a link the picker no longer offers);
 * - typed names (guest hosts, a writer) that name exactly one of those gurus (name or alias) become links; the rest
 *   stay as typed text, and new or changed leftover text goes back on the review list;
 * - nothing here creates a registry record.
 */

export type RegistryPublication = { id: string; name: string; code: string | null; setupRecordId: string | null };
export type RegistryGuru = { id: string; name: string; aliases: string[]; publicationIds: string[] };
export type RegistryList = { id: string; name: string; publicationId: string };
export type CalendarRegistry = { publications: RegistryPublication[]; gurus: RegistryGuru[]; lists: RegistryList[] };

export const MAX_GURUS = 20;

export type NameMatch = { kind: "linked"; guru: RegistryGuru } | { kind: "ambiguous"; gurus: RegistryGuru[] } | { kind: "none" };

/** The guru a typed name names: its name or one of its aliases, compared as normalizeName does. */
export function matchGuru(gurus: readonly RegistryGuru[], text: string): NameMatch {
  const key = normalizeName(text);
  if (!key) return { kind: "none" };
  const pool = gurus.filter((g) => [g.name, ...g.aliases].some((n) => normalizeName(n) === key));
  if (pool.length === 1) return { kind: "linked", guru: pool[0]! };
  return pool.length ? { kind: "ambiguous", gurus: pool } : { kind: "none" };
}

/** Typed names → guru ids (in order, no repeats) and the names that matched no guru or several (kept as text). */
export function resolveNames(gurus: readonly RegistryGuru[], names: readonly string[]): { guruIds: string[]; leftover: string[] } {
  const guruIds: string[] = [];
  const leftover: string[] = [];
  for (const raw of names) {
    const name = raw.trim();
    if (!name) continue;
    const m = matchGuru(gurus, name);
    if (m.kind === "linked") {
      if (!guruIds.includes(m.guru.id)) guruIds.push(m.guru.id);
    } else if (!leftover.includes(name)) leftover.push(name);
  }
  return { guruIds, leftover };
}

function pickIds(wanted: readonly string[], allowed: ReadonlySet<string>): string[] {
  const out: string[] = [];
  for (const raw of wanted) {
    const id = raw.trim().toLowerCase();
    if (id && allowed.has(id) && !out.includes(id)) out.push(id);
  }
  return out;
}

/**
 * What an event's pickers save. publicationId: one of the registry's publications or the event's own; guruIds: the
 * picked gurus (the registry's or the event's own); guestHosts: typed names, those naming a guru become links.
 */
export function pickEventLinks(
  input: { publicationId: string; guruIds: readonly string[]; guestHosts: readonly string[] },
  registry: CalendarRegistry,
  current: { publicationId: string | null; guruIds: readonly string[] } | null,
): { publicationId: string | null; guruIds: string[]; hosts: string[] } {
  const pubChoice = input.publicationId.trim().toLowerCase();
  const pubs = new Set([...registry.publications.map((p) => p.id), ...(current?.publicationId ? [current.publicationId] : [])]);
  const picked = pickIds(input.guruIds, new Set([...registry.gurus.map((g) => g.id), ...(current?.guruIds ?? [])]));
  const typed = resolveNames(registry.gurus, input.guestHosts);
  const guruIds = [...picked, ...typed.guruIds.filter((id) => !picked.includes(id))].slice(0, MAX_GURUS);
  return { publicationId: pubChoice && pubs.has(pubChoice) ? pubChoice : null, guruIds, hosts: typed.leftover.slice(0, 40) };
}

/**
 * What an issue's pickers save. guruId: the picked guru (the registry's or the issue's own); a typed writer naming one
 * guru links it when no guru is picked (and is dropped when it names the picked one). listId: a list of the issue's
 * registry publication (or the issue's own list while the publication is unchanged).
 */
export function pickIssueLinks(
  input: { guruId: string; listId: string; writer: string | null },
  registry: CalendarRegistry,
  registryPublicationId: string | null,
  current: { guruId: string | null; listId: string | null; registryPublicationId: string | null } | null,
): { guruId: string | null; listId: string | null; writer: string | null } {
  const gurus = new Set([...registry.gurus.map((g) => g.id), ...(current?.guruId ? [current.guruId] : [])]);
  let guruId = pickIds([input.guruId], gurus)[0] ?? null;
  let writer = input.writer?.trim() || null;
  if (writer) {
    const m = matchGuru(registry.gurus, writer);
    if (m.kind === "linked" && (!guruId || guruId === m.guru.id)) {
      guruId = m.guru.id;
      writer = null;
    }
  }
  const lists = new Set(registry.lists.filter((l) => registryPublicationId && l.publicationId === registryPublicationId).map((l) => l.id));
  if (current?.listId && current.registryPublicationId === registryPublicationId) lists.add(current.listId);
  const listId = pickIds([input.listId], lists)[0] ?? null;
  return { guruId, listId, writer };
}

/** Leftover text, compared without case or order. */
function textKey(values: readonly (string | null | undefined)[]): string {
  return values
    .map((v) => (v ?? "").trim().toLowerCase())
    .filter(Boolean)
    .sort()
    .join("\n");
}

/**
 * The review mark after a save: kept while the leftover text is the same text an editor already reviewed, cleared
 * (back on the review list) when the leftover text changed. No leftover text: nothing to review (null).
 */
export function reviewedAfterSave(before: readonly (string | null | undefined)[], after: readonly (string | null | undefined)[], reviewedAt: Date | null): Date | null {
  if (!textKey(after)) return null;
  return textKey(before) === textKey(after) ? reviewedAt : null;
}

/** The registry publication of a Publication Setup record (by the record's id). */
export function registryPublicationOf(registry: CalendarRegistry, setupRecordId: string | null | undefined): RegistryPublication | null {
  if (!setupRecordId) return null;
  return registry.publications.find((p) => p.setupRecordId === setupRecordId) ?? null;
}

/**
 * A list's name without its publication's name or code in front ("McCall Innovation Report Editorial" → "Editorial"),
 * for pickers that already show the publication. Names that would be empty, or would repeat another list's short
 * name, stay whole.
 */
export function shortListNames(lists: readonly { id: string; name: string }[], publication: { name: string; code: string | null }): Map<string, string> {
  const strip = (name: string): string => {
    for (const prefix of [publication.name, publication.name.replace(/^the\s+/i, ""), publication.code ?? ""]) {
      if (!prefix || !name.toLowerCase().startsWith(prefix.toLowerCase())) continue;
      const rest = name.slice(prefix.length);
      // Only at a word break: "XAI Editorial" loses "XAI", "XAIR Editorial" does not.
      if (rest && /^[A-Za-z0-9]/.test(rest)) continue;
      const short = rest.replace(/^[\s\-–—:·|/,]+/, "").trim();
      if (short) return short;
    }
    return name;
  };
  const short = new Map(lists.map((l) => [l.id, strip(l.name)]));
  const counts = new Map<string, number>();
  for (const s of short.values()) counts.set(s.toLowerCase(), (counts.get(s.toLowerCase()) ?? 0) + 1);
  for (const l of lists) if ((counts.get(short.get(l.id)!.toLowerCase()) ?? 0) > 1) short.set(l.id, l.name);
  return short;
}

/** One label per guru for a shared picker (datalist): the name, with the guru's first publication (or a number) when two gurus share a name. */
export function guruChoices(registry: CalendarRegistry): { id: string; label: string }[] {
  const pubName = new Map(registry.publications.map((p) => [p.id, p.name]));
  const byName = new Map<string, number>();
  for (const g of registry.gurus) byName.set(g.name.trim().toLowerCase(), (byName.get(g.name.trim().toLowerCase()) ?? 0) + 1);
  const used = new Set<string>();
  return registry.gurus.map((g) => {
    let label = g.name.trim();
    if ((byName.get(label.toLowerCase()) ?? 0) > 1) {
      const pub = g.publicationIds.map((id) => pubName.get(id)).find(Boolean);
      label = pub ? `${label} (${pub})` : label;
    }
    let unique = label;
    for (let n = 2; used.has(unique.toLowerCase()); n += 1) unique = `${label} (${n})`;
    used.add(unique.toLowerCase());
    return { id: g.id, label: unique };
  });
}

/** A guru picked on Needs linking: its id, or its label from guruChoices (case ignored). Null when it is neither. */
export function resolveGuruChoice(registry: CalendarRegistry, choice: string): string | null {
  const wanted = choice.trim();
  if (!wanted) return null;
  const byId = registry.gurus.find((g) => g.id === wanted.toLowerCase());
  if (byId) return byId.id;
  return guruChoices(registry).find((c) => c.label.toLowerCase() === wanted.toLowerCase())?.id ?? null;
}

/** A Publication Setup publication's label in pickers ("XAI · McCall Innovation Report"). */
export const setupPublicationLabel = (p: { code: string; name: string }): string => `${p.code} · ${p.name}`;
