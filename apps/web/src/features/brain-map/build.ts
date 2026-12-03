/**
 * Brain Map: turns registry, promo and note rows into the map the 3D view draws. Pure (no database), so the same
 * rules build the console's Master Brain map and an organization's own map, and tests can check them.
 *
 * The map is a tree: the publishing industry at the center, then niches, publishing groups, publishers, brands,
 * publications, and inside them gurus and contributors, promos and notes. Every name is read from its record
 * (publications registry, promos, notes); nothing here creates or copies a record. A note is placed on the record its
 * title or folder names (publication, guru, brand or publisher, by name, alias or pub code); otherwise on its brand's
 * registry record, its niche, or the industry core. A promo with no registry publication or publisher sits in
 * "Needs review" until staff link it.
 */

import { pushTargets, type BrandRef } from "../../../../../modules/knowledge/main-brain";
import { normalizeName } from "../promo-model/registry-core";

export { normalizeName };

export type MapKind = "industry" | "niche" | "group" | "publisher" | "brand" | "publication" | "guru" | "contributor" | "promo" | "note" | "review";

/** Promo result on the map: from the Promo Model's tier, or "market" for another publisher's promo. */
export type PromoResult = "winning" | "average" | "under" | "untested" | "market";

export type MapNode = {
  id: string;
  k: MapKind;
  /** Display name, read from the record. */
  n: string;
  /** Parent node id (null only for the industry core). */
  p: string | null;
  /** Pub code (publications) or folder (notes). */
  code?: string;
  /** Promo result. */
  tier?: PromoResult;
  /** Promo format (VSL, order form...). */
  type?: string;
  /** Where the record opens. */
  href?: string;
  /** Cross links (a guru's publications, a promo's gurus). */
  links?: string[];
  /** Console only: indexes into `orgs` of the organizations whose Brain holds this. */
  acc?: number[];
  /** Console only: every organization can see it. */
  all?: true;
};

export type MapOrg = { id: string; name: string };

export type BrainMapData = {
  scope: "master" | "org";
  nodes: MapNode[];
  /** Console only: organizations for the access colors. */
  orgs: MapOrg[];
  /** Changes whenever anything on the map changes; the page polls it to refresh. */
  version: string;
  /** Rows left out to keep the map fast. */
  truncated: { notes: number; promos: number };
  /** Console only: legend words for the access view (sent by the server so organization pages never carry them). */
  accessLabels?: { every: string; none: string };
};

export type Niche = "finance" | "health" | "general";

export type RegistryPublisher = { id: string; name: string; aliases: string[]; parentId: string | null; type: string; feed: string; feeds?: string[]; linkedOrganizationId: string | null };
export type RegistryBrand = { id: string; publisherId: string; name: string; aliases: string[]; linkedBrandId: string | null };
export type RegistryPublication = { id: string; publisherId: string; brandId: string | null; name: string; aliases: string[]; code: string | null; linkedOrganizationId: string | null };
export type RegistryGuru = { id: string; name: string; aliases: string[]; publisherId: string | null; publications: { publicationId: string; role: string }[] };

export type PromoRow = {
  id: string;
  title: string;
  organizationId: string;
  publicationRefId: string | null;
  publisherRefId: string | null;
  result: PromoResult;
  type: string | null;
  guruIds: string[];
  href: string;
  /** Console only: every organization can read it (market or shared). */
  sharedWithAll?: boolean;
  /** Console only: only platform staff see it. */
  platformOnly?: boolean;
};

export type NoteRow = {
  id: string;
  title: string;
  folder: string | null;
  niche: Niche;
  /** Organization brand the note belongs to (org notes) or was learned from (Master Brain notes). */
  brandId: string | null;
  href: string;
  /** Console only. */
  access?: { all: boolean; orgIds: string[] };
};

export type BuildInput = {
  scope: "master" | "org";
  publishers: RegistryPublisher[];
  brands: RegistryBrand[];
  publications: RegistryPublication[];
  gurus: RegistryGuru[];
  promos: PromoRow[];
  notes: NoteRow[];
  /** Console only: organizations, and which organization owns each organization brand. */
  orgs?: MapOrg[];
  brandOrg?: Map<string, string>;
  /** Niches that always show (an organization's brand niches). */
  niches?: Niche[];
  /** Console: registry pages open from the map. */
  registryHrefs?: boolean;
  version?: string;
  truncated?: { notes: number; promos: number };
};

export const ROOT_ID = "industry";
export const REVIEW_ID = "review";
const NICHE_NAMES: Record<Niche, string> = { finance: "Finance", health: "Health", general: "General" };

export const nicheOfFeed = (feed: string | null | undefined): Niche => (feed === "HEALTH" ? "health" : "finance");
export const asNiche = (value: string | null | undefined): Niche => (value === "finance" || value === "health" ? value : "general");

type Hit = { id: string; rank: number; start: number; end: number };
type Entry = { ids: Set<string>; rank: number; single: boolean };
const KIND_RANK: Partial<Record<MapKind, number>> = { guru: 4, contributor: 4, publication: 3, brand: 2, publisher: 1 };
const MAX_WORDS = 6;

/**
 * Index of record names, aliases and pub codes, for placing notes on the record they talk about. Names use the
 * registry's own normalizer (promo-model/registry-core), so the map resolves text exactly like promos and iSpy do.
 * A name or code that belongs to two records is ambiguous and matches nothing (the note falls back to its brand or
 * niche), never a guess.
 */
export class NameIndex {
  private readonly names = new Map<string, Entry>();
  private readonly codes = new Map<string, Entry>();

  private put(map: Map<string, Entry>, key: string, id: string, rank: number, single: boolean) {
    const known = map.get(key);
    if (!known) map.set(key, { ids: new Set([id]), rank, single });
    else {
      known.ids.add(id);
      known.rank = Math.max(known.rank, rank);
    }
  }

  add(id: string, kind: MapKind, names: (string | null | undefined)[], code?: string | null) {
    const rank = KIND_RANK[kind] ?? 0;
    for (const raw of names) {
      if (!raw) continue;
      // Upper-case acronyms ("MTA") resolve like pub codes.
      if (/^[A-Z0-9]{3,8}$/.test(raw.trim())) {
        this.put(this.codes, raw.trim(), id, rank, true);
        continue;
      }
      const key = normalizeName(raw);
      const words = key.split(" ").filter(Boolean).length;
      // Very short names ("war", "ai") would match ordinary words.
      if (key.length < 4 || words === 0 || words > MAX_WORDS) continue;
      this.put(this.names, key, id, rank, words === 1);
    }
    const c = (code ?? "").trim().toUpperCase();
    if (/^[A-Z0-9]{3,8}$/.test(c)) this.put(this.codes, c, id, KIND_RANK.publication!, true);
  }

  /** The record a whole name (a folder segment) is, or null. */
  exact(text: string): string | null {
    const entry = this.names.get(normalizeName(text));
    return entry && entry.ids.size === 1 ? [...entry.ids][0]! : null;
  }

  /**
   * The record a title names. Every name found counts; a name inside a longer one ("Monument Traders" in "Monument
   * Traders Alliance") gives way to it; then the most specific kind wins ("Nate Bear - Monument Traders Alliance" is the
   * guru). One-word names count only when capitalised; pub codes only in capitals of 3+ letters, and not in titles
   * written all in capitals.
   */
  match(text: string): string | null {
    const tokens = text.split(/[^\p{L}\p{N}&]+/u).filter(Boolean);
    const hits: Hit[] = [];
    for (let i = 0; i < tokens.length; i++) {
      for (let len = Math.min(MAX_WORDS, tokens.length - i); len >= 1; len--) {
        const entry = this.names.get(normalizeName(tokens.slice(i, i + len).join(" ")));
        if (!entry || entry.ids.size !== 1) continue;
        if (len === 1 && !/^\p{Lu}/u.test(tokens[i]!)) continue;
        hits.push({ id: [...entry.ids][0]!, rank: entry.rank, start: i, end: i + len });
      }
    }
    const letters = text.replace(/[^A-Za-z]/g, "");
    const shouting = letters.length > 0 && letters.replace(/[^A-Z]/g, "").length / letters.length > 0.6;
    if (!shouting) {
      tokens.forEach((token, i) => {
        if (!/^[A-Z0-9]{3,8}$/.test(token) || !/[A-Z]/.test(token)) return;
        const entry = this.codes.get(token);
        if (entry && entry.ids.size === 1) hits.push({ id: [...entry.ids][0]!, rank: entry.rank, start: i, end: i + 1 });
      });
    }
    const kept = hits.filter((h) => !hits.some((o) => o !== h && o.start <= h.start && o.end >= h.end && o.end - o.start > h.end - h.start));
    kept.sort((a, b) => b.rank - a.rank || b.end - b.start - (a.end - a.start) || a.start - b.start);
    return kept[0]?.id ?? null;
  }
}

const pid = (id: string) => `publisher:${id}`;
const bid = (id: string) => `brand:${id}`;
const pubid = (id: string) => `publication:${id}`;
const gid = (id: string) => `guru:${id}`;
const nicheId = (niche: Niche) => `niche:${niche}`;
const externalId = (niche: Niche) => `group:external:${niche}`;

export function buildBrainMap(input: BuildInput): BrainMapData {
  const master = input.scope === "master";
  const orgs = master ? (input.orgs ?? []) : [];
  const orgIndex = new Map(orgs.map((o, i) => [o.id, i]));
  const nodes = new Map<string, MapNode>();
  const access = new Map<string, Set<string>>();
  const grant = (id: string, orgId: string | null | undefined) => {
    if (!master || !orgId || !orgIndex.has(orgId)) return;
    let set = access.get(id);
    if (!set) access.set(id, (set = new Set()));
    set.add(orgId);
  };
  const add = (node: MapNode) => {
    nodes.set(node.id, node);
    return node;
  };
  const href = (path: string) => (input.registryHrefs ? path : undefined);

  add({ id: ROOT_ID, k: "industry", n: "Publishing industry", p: null, all: master ? true : undefined });
  const niche = (n: Niche) => nodes.get(nicheId(n)) ?? add({ id: nicheId(n), k: "niche", n: NICHE_NAMES[n], p: ROOT_ID, all: master ? true : undefined });
  for (const n of input.niches ?? []) niche(n);

  // Groups: registry publishers of type GROUP. A publisher's group is its nearest GROUP ancestor; publishers with none
  // sit under "External" in their niche.
  const publishers = new Map(input.publishers.map((p) => [p.id, p]));
  const groupOf = (p: RegistryPublisher): RegistryPublisher | null => {
    const seen = new Set<string>();
    let cur = p.parentId ? publishers.get(p.parentId) : undefined;
    while (cur && !seen.has(cur.id)) {
      if (cur.type === "GROUP") return cur;
      seen.add(cur.id);
      cur = cur.parentId ? publishers.get(cur.parentId) : undefined;
    }
    return null;
  };
  // A group can span several niches (Agora: finance and health). It has a node in each: its first niche's node is
  // publisher:<id>, the others publisher:<id>:<niche>. A member sits under the node of its own niche.
  const groupNiches = (g: RegistryPublisher): Niche[] => [...new Set((g.feeds?.length ? g.feeds : [g.feed]).map(nicheOfFeed))];
  const groupNode = (g: RegistryPublisher, memberNiche?: Niche) => {
    const all = groupNiches(g);
    const target = memberNiche && all.includes(memberNiche) ? memberNiche : all[0]!;
    const id = target === all[0] ? pid(g.id) : `${pid(g.id)}:${target}`;
    return nodes.get(id) ?? add({ id, k: "group", n: g.name, p: niche(target).id, href: href(`/publications/publishers/${g.id}`), all: master ? true : undefined });
  };
  const external = (n: Niche) => nodes.get(externalId(n)) ?? add({ id: externalId(n), k: "group", n: "External", p: niche(n).id, all: master ? true : undefined });

  const index = new NameIndex();
  for (const p of input.publishers) {
    if (p.type === "GROUP" && !groupOf(p)) {
      for (const n of groupNiches(p)) groupNode(p, n);
      index.add(pid(p.id), "publisher", [p.name, ...p.aliases]);
      continue;
    }
    const g = groupOf(p);
    const parent = g ? groupNode(g, nicheOfFeed(p.feed)).id : external(nicheOfFeed(p.feed)).id;
    add({ id: pid(p.id), k: "publisher", n: p.name, p: parent, href: href(`/publications/publishers/${p.id}`) });
    grant(pid(p.id), p.linkedOrganizationId);
    index.add(pid(p.id), "publisher", [p.name, ...p.aliases]);
  }
  const publisherNode = (id: string | null | undefined) => (id ? nodes.get(pid(id)) : undefined);

  for (const b of input.brands) {
    const parent = publisherNode(b.publisherId);
    if (!parent) continue;
    add({ id: bid(b.id), k: "brand", n: b.name, p: parent.id, href: href(`/publications/brands/${b.id}`) });
    grant(bid(b.id), (b.linkedBrandId && input.brandOrg?.get(b.linkedBrandId)) || publishers.get(b.publisherId)?.linkedOrganizationId);
    index.add(bid(b.id), "brand", [b.name, ...b.aliases]);
  }
  // Organization brand -> its registry brand, for placing notes that name nothing.
  const registryBrandOf = new Map<string, string>();
  for (const b of input.brands) if (b.linkedBrandId && nodes.has(bid(b.id))) registryBrandOf.set(b.linkedBrandId, bid(b.id));

  for (const pub of input.publications) {
    const owner = publisherNode(pub.publisherId);
    if (!owner) continue;
    const parent = (pub.brandId && nodes.get(bid(pub.brandId))) || owner;
    add({ id: pubid(pub.id), k: "publication", n: pub.name, p: parent.id, code: pub.code ?? undefined, href: href(`/publications/publications/${pub.id}`) });
    grant(pubid(pub.id), pub.linkedOrganizationId ?? publishers.get(pub.publisherId)?.linkedOrganizationId);
    index.add(pubid(pub.id), "publication", [pub.name, ...pub.aliases], pub.code);
  }

  // Gurus sit beside their first publication's brand; an editor role anywhere makes them a guru, else a contributor.
  for (const g of input.gurus) {
    const pubs = g.publications.filter((l) => nodes.has(pubid(l.publicationId)));
    const home = pubs[0] ? nodes.get(pubid(pubs[0].publicationId))!.p : publisherNode(g.publisherId)?.id;
    if (!home) continue;
    const kind: MapKind = pubs.length === 0 || pubs.some((l) => l.role !== "contributor") ? "guru" : "contributor";
    add({ id: gid(g.id), k: kind, n: g.name, p: home, links: pubs.map((l) => pubid(l.publicationId)), href: href(`/publications/gurus/${g.id}`) });
    for (const l of pubs) for (const o of access.get(pubid(l.publicationId)) ?? []) grant(gid(g.id), o);
    index.add(gid(g.id), kind, [g.name, ...g.aliases]);
  }

  let review: MapNode | undefined;
  for (const promo of input.promos) {
    let parent = (promo.publicationRefId && nodes.get(pubid(promo.publicationRefId))) || publisherNode(promo.publisherRefId);
    if (!parent) parent = review ??= add({ id: REVIEW_ID, k: "review", n: "Needs review", p: ROOT_ID });
    const links = promo.guruIds.map(gid).filter((id) => nodes.has(id));
    add({ id: `promo:${promo.id}`, k: "promo", n: promo.title, p: parent.id, tier: promo.result, type: promo.type ?? undefined, href: promo.href, links: links.length ? links : undefined, all: master && promo.sharedWithAll ? true : undefined });
    if (!promo.platformOnly) grant(`promo:${promo.id}`, promo.organizationId);
  }

  for (const note of input.notes) {
    const segments = (note.folder ?? "").split("/").filter(Boolean).reverse();
    const named = segments.map((seg) => index.exact(seg)).find(Boolean) ?? index.match(note.title) ?? segments.map((seg) => index.match(seg)).find(Boolean) ?? null;
    const parent = named ?? (note.brandId ? registryBrandOf.get(note.brandId) : undefined) ?? niche(note.niche).id;
    const id = `note:${note.id}`;
    add({ id, k: "note", n: note.title, p: parent, code: note.folder ?? undefined, href: note.href, all: master && note.access?.all ? true : undefined });
    for (const o of note.access?.orgIds ?? []) grant(id, o);
  }

  const list = [...nodes.values()];
  if (master) {
    for (const node of list) {
      const set = access.get(node.id);
      if (set?.size) node.acc = [...set].map((o) => orgIndex.get(o)!).sort((a, b) => a - b);
    }
  }
  return {
    scope: input.scope,
    nodes: list,
    orgs,
    version: input.version ?? String(list.length),
    truncated: input.truncated ?? { notes: 0, promos: 0 },
    ...(master ? { accessLabels: { every: "Every organization", none: "Master Brain only" } } : {}),
  };
}

/** Promo Model tier (Top 10%..Bottom 10%) to the map's promo result. */
export function resultOfTier(tier: string | null | undefined, isBestPerformer = false): PromoResult {
  if (tier === "top10" || tier === "upper") return "winning";
  if (tier === "middle") return "average";
  if (tier === "lower" || tier === "bottom10") return "under";
  return isBestPerformer ? "winning" : "untested";
}

/**
 * Which organizations hold a copy of a Master Brain note: exactly the brands push-down copies it to
 * (`pushTargets`, the rule features/main-brain/push.ts runs; suspended organizations are left out of `brands` by the
 * caller). Copies appear after the hourly push-down run. The organization a note was learned from holds its own
 * source note, not this one, so it does not count.
 */
export function noteAccess(
  note: { niche: string; pushScope: string; targets: { brandId: string; organizationId: string }[] },
  brands: readonly BrandRef[],
  allOrgIds: string[],
): { all: boolean; orgIds: string[] } {
  const scope = note.pushScope === "ALL" || note.pushScope === "SELECTED" ? note.pushScope : "NONE";
  const reached = pushTargets(scope, note.targets.map((t) => ({ id: t.brandId, organizationId: t.organizationId })), brands, note.niche);
  const ids = [...new Set(reached.map((b) => b.organizationId))];
  const all = allOrgIds.length > 0 && allOrgIds.every((o) => ids.includes(o));
  return { all, orgIds: all ? [] : ids };
}
