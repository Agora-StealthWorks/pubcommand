/**
 * Reporting → Mailings: link a send's text to the Publications registry (pure; the index is loaded by sync.ts).
 *
 * Free text is input, never a record (docs/DATA-MODEL.md): the sender ("Affiliate") resolves to a publisher by name or
 * alias ("AF: " stripped); the list code ("WEALTHRE", "SKODED") to a registry list by its editorial or dedicated pub
 * code, else its name or a synonym; failing a list, the code (or the code without a trailing "DED") to a publication's
 * pub code. Nothing matched stays unmatched and shows on Reporting → Sources → Mailings: not in the registry, where
 * staff add the code to the right list's synonyms (the alias lives on the owner).
 */
import { normalizeName, normalizePubCode, resolvePublisher, type RegistryIndex } from "../promo-model/registry-core";
import { splitAffiliate } from "../promo-model/reporting-products";

export type RegistryList = { id: string; publisherId: string; publicationId: string | null; name: string; synonyms: string[]; editorialPubCode: string | null; dedicatedPubCode: string | null };
export type RegistryPub = { id: string; publisherId: string; code: string | null };
export type ListIndex = { lists: RegistryList[]; publications: RegistryPub[] };
export type ListLink = { status: "linked" | "ambiguous" | "unmatched"; listId: string | null; publicationId: string | null; publisherId: string | null };

const unique = <T,>(items: T[]) => [...new Set(items)];

/** Narrow candidates to the sender's publisher when that leaves any; one left is a link, several are ambiguous. */
function pick<T extends { id: string; publisherId: string }>(found: T[], publisherId: string | null): { one: T | null; many: boolean } {
  const ids = unique(found.map((f) => f.id));
  if (!ids.length) return { one: null, many: false };
  const mine = publisherId ? found.filter((f) => f.publisherId === publisherId) : [];
  const pool = mine.length ? mine : found;
  const poolIds = unique(pool.map((f) => f.id));
  return poolIds.length === 1 ? { one: pool[0]!, many: false } : { one: null, many: true };
}

export function resolveList(index: ListIndex, listCode: string, listName: string, publisherId: string | null): ListLink {
  const code = normalizePubCode(listCode);
  const name = normalizeName(listName);
  const codeName = normalizeName(listCode);
  const fromList = (l: RegistryList): ListLink => ({ status: "linked", listId: l.id, publicationId: l.publicationId, publisherId: l.publisherId });
  if (code) {
    const byCode = pick(index.lists.filter((l) => normalizePubCode(l.editorialPubCode) === code || normalizePubCode(l.dedicatedPubCode) === code), publisherId);
    if (byCode.one) return fromList(byCode.one);
    if (byCode.many) return { status: "ambiguous", listId: null, publicationId: null, publisherId };
  }
  const names = [codeName, name].filter(Boolean);
  if (names.length) {
    const byName = pick(index.lists.filter((l) => [l.name, ...l.synonyms].map(normalizeName).some((n) => names.includes(n))), publisherId);
    if (byName.one) return fromList(byName.one);
    if (byName.many) return { status: "ambiguous", listId: null, publicationId: null, publisherId };
  }
  // No list: the publication by pub code ("SKO"), or a dedicated list's base code ("SKODED" → "SKO").
  for (const pubCode of unique([code, code.endsWith("DED") ? code.slice(0, -3) : ""]).filter(Boolean)) {
    const byPub = pick(index.publications.filter((p) => normalizePubCode(p.code) === pubCode), publisherId);
    if (byPub.one) return { status: "linked", listId: null, publicationId: byPub.one.id, publisherId: byPub.one.publisherId };
    if (byPub.many) return { status: "ambiguous", listId: null, publicationId: null, publisherId };
  }
  return { status: "unmatched", listId: null, publicationId: null, publisherId };
}

/** The sender or the offer's owner → a registry publisher id (null when not matched or ambiguous). */
export function resolveAffiliate(registry: RegistryIndex, affiliate: string): string | null {
  const { name } = splitAffiliate(affiliate);
  if (!name) return null;
  const r = resolvePublisher(registry, name);
  return r.status === "linked" ? r.id : null;
}

export type SendLinks = { publisherId: string | null; listId: string | null; publicationId: string | null; linkStatus: ListLink["status"] };

/** All of a send's links: the sender first (it narrows the list), then the list. */
export function linkSend(registry: RegistryIndex, lists: ListIndex, send: { affiliateRaw: string; listCode: string; listName: string }): SendLinks {
  const senderId = resolveAffiliate(registry, send.affiliateRaw);
  const list = resolveList(lists, send.listCode, send.listName, senderId);
  return { publisherId: senderId ?? list.publisherId, listId: list.listId, publicationId: list.publicationId, linkStatus: list.status };
}
