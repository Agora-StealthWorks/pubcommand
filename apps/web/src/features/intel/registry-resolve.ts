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

/** How an extracted name that matches no registry guru is shown and counted: it is never made a record. */
export const NOT_IN_PUBLICATIONS = " (not in Publications)";

/**
 * An unmatched name, marked. `spelling` (optional, shared across calls) keeps the first spelling seen per normalized
 * name, so "Jane DOE" and "jane doe" count as one.
 */
function markUnmatched(name: string, spelling?: Map<string, string>): string {
  const key = normalizeName(name);
  let shown = name.trim();
  if (spelling) {
    const seen = spelling.get(key);
    if (seen) shown = seen;
    else spelling.set(key, shown);
  }
  return `${shown}${NOT_IN_PUBLICATIONS}`;
}

/**
 * Extracted guru names → the registry gurus' own names (one per guru), for counts such as iSpy Trends' "Gurus",
 * then the names that match no editor guru, marked " (not in Publications)" (one per normalized name).
 */
export function registryGuruNamesOf(index: RegistryIndex, names: readonly string[], publisherId: string | null, spelling?: Map<string, string>): string[] {
  const { guruIds, unmatched } = resolveIntelExperts(index, names, { publisherId });
  return [...guruNames(index, guruIds), ...unmatched.map((name) => markUnmatched(name, spelling))];
}

/**
 * A capture's experts for the radar and digests: its linked registry gurus (ispy_guru_ids) by registry name, then the
 * extracted names that match no registry guru, marked " (not in Publications)". An extracted name that is a linked
 * guru's name or alias, or that resolves to a registry guru, is not repeated as text.
 */
export function captureExpertNames(index: RegistryIndex, guruIds: readonly string[], extracted: readonly string[], publisherId: string | null): string[] {
  const linked = new Set(
    guruIds.flatMap((id) => {
      const g = index.guruById.get(id);
      return g ? [g.name, ...g.aliases].map(normalizeName) : [];
    }),
  );
  const unmatched = resolveIntelExperts(index, extracted, { publisherId }).unmatched.filter((name) => !linked.has(normalizeName(name)));
  return [...guruNames(index, guruIds), ...unmatched.map((name) => markUnmatched(name))];
}

/** Guru ids → names, in the registry's spelling, skipping ids that are no longer in the registry. */
export function guruNames(index: RegistryIndex, guruIds: readonly string[]): string[] {
  return guruIds.map((id) => index.guruById.get(id)?.name).filter((name): name is string => Boolean(name));
}
