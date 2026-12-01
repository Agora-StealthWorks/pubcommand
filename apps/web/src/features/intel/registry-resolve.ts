/**
 * iSpy captures (Intel) → the Publications registry. Pure: which registry gurus an email's or video's extracted
 * expert names are, and which registry list its sender is. Intel keeps no experts or lists of its own
 * (docs/DATA-MODEL.md, "One record per real thing"): a name that matches no record, or several, is left as the
 * extracted text and nothing is created.
 *
 * Experts: exact name or alias of a registry guru, editors only (contributor-only gurus are support staff and are
 * never matched), narrowed by the capture's publication and publisher (registry-core resolveGurus). Lists: exact
 * name or synonym of a registry list (ispy_lists, which live under a publication), within the capture's publisher
 * when it has one; without one, only a match that is unique among the lists the organization may see.
 */
import { normalizeName, resolveGurus, type RegistryIndex } from "../promo-model/registry-core";

export type IntelRegistryList = { id: string; publisherId: string; publicationId: string | null; name: string; synonyms: readonly string[] };

/** The registry gurus the names point at (linked only) and the names left as text. */
export function resolveIntelExperts(
  index: RegistryIndex,
  names: readonly string[],
  context: { publisherId?: string | null; publicationId?: string | null } = {},
): { guruIds: string[]; unmatched: string[] } {
  const guruIds: string[] = [];
  const unmatched: string[] = [];
  for (const { name, resolution } of resolveGurus(index, names, context)) {
    if (resolution.status === "linked" && resolution.id) {
      if (!guruIds.includes(resolution.id)) guruIds.push(resolution.id);
    } else if (name) {
      unmatched.push(name);
    }
  }
  return { guruIds, unmatched };
}

/**
 * The registry list a sender is. Only lists of publishers this organization may see (`index` is the org's view).
 * The sender's display name must equal a list's name or synonym; with a publisher, only that publisher's lists count.
 */
export function resolveIntelList(
  index: RegistryIndex,
  lists: readonly IntelRegistryList[],
  sender: { fromName: string | null },
  publisherId: string | null,
): string | null {
  const displayName = (sender.fromName ?? "").replace(/["']/g, "").trim();
  if (!displayName || displayName.includes("@")) return null;
  const key = normalizeName(displayName);
  if (!key) return null;
  const visible = lists.filter((list) => index.publisherById.has(list.publisherId) && (!publisherId || list.publisherId === publisherId));
  const matches = visible.filter((list) => [list.name, ...list.synonyms].some((name) => normalizeName(name) === key));
  if (matches.length === 1) return matches[0]!.id;
  // A list's own name beats another's synonym.
  const named = matches.filter((list) => normalizeName(list.name) === key);
  return named.length === 1 ? named[0]!.id : null;
}

/**
 * Extracted guru names → the registry gurus' own names (one per guru), for counts such as iSpy Trends' "Gurus":
 * names that match no editor guru are not counted.
 */
export function registryGuruNamesOf(index: RegistryIndex, names: readonly string[], publisherId: string | null): string[] {
  return guruNames(index, resolveIntelExperts(index, names, { publisherId }).guruIds);
}

/** Guru ids → names, in the registry's spelling, skipping ids that are no longer in the registry. */
export function guruNames(index: RegistryIndex, guruIds: readonly string[]): string[] {
  return guruIds.map((id) => index.guruById.get(id)?.name).filter((name): name is string => Boolean(name));
}
