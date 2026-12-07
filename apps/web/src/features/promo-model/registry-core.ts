/**
 * The Publications registry (ispy_publishers / ispy_publications / ispy_gurus) as the promo record sees it: one
 * canonical record per publisher, publication and guru (AGENTS.md "One record per real thing", docs/DATA-MODEL.md).
 * Pure: matching free text to registry records, the cascading option lists of every picker and filter, auto-links
 * from a publication, and the promo type (front-end / back-end) resolution order. The database side is
 * registry-links.ts.
 *
 * Matching is exact or alias only, after normalizing case, a leading "the", punctuation and "&" vs "and". Ambiguous
 * or unmatched text resolves to nothing (the caller records it for review); it never creates a registry record.
 */
import { DEFAULT_PUBLICATION_TYPES, isUngradedType, modelBucketOf, type PublicationType } from "../publication-types/core";
import type { PromoBucket } from "./view-types";

export type RegistryPublisher = {
  id: string;
  name: string;
  /** Other names it goes by (Reporting's affiliate name, an old name). */
  aliases?: string[];
  /** INTERNAL | COMPETITOR | AFFILIATE | UNKNOWN | GROUP */
  type: string;
  domains: string[];
  linkedOrganizationId: string | null;
  /** iSpy "hide from other organizations": only its linked organization (and the console) sees it. */
  hideFromOtherOrgs?: boolean;
  /** The linked PubCommand organization's name: also a name the publisher goes by. */
  organizationName?: string | null;
};

export type RegistryPublication = {
  id: string;
  publisherId: string;
  name: string;
  aliases: string[];
  code: string | null;
  /** Its publication type key (publication_types.key: front_end, back_end, pro…). */
  funnel: string | null;
  /** Gurus linked to it (ispy_guru_publications). */
  guruIds: string[];
  /** Of those, the editors (ispy_guru_publications.role editor). */
  editorIds?: string[];
  /** Its brand / franchise (ispy_brands), when set. */
  brandId?: string | null;
};

export type RegistryGuru = {
  id: string;
  name: string;
  aliases: string[];
  publisherId: string | null;
  /** Publications it is the editor of (ispy_guru_publications with role editor). */
  publicationIds: string[];
  /**
   * Linked to publications only as a contributor (support staff sometimes used in emails): never offered in guru menus
   * or matched from promo text. A guru with no links at all is not contributor-only.
   */
  contributorOnly?: boolean;
};

/** A live brand / franchise of a publisher (ispy_brands): promo text that names it means its publisher. */
export type RegistryBrand = {
  id: string;
  name: string;
  aliases: string[];
  publisherId: string;
};

/**
 * A name the registry no longer uses: a publisher or brand that was merged or folded into another record (soft-deleted,
 * the merge recorded in the platform audit). Promo text that names it means the live publisher it now belongs to.
 */
export type RetiredName = {
  /** The retired record's name and aliases. */
  names: string[];
  /** The live publisher it ended up in (merge chains followed). */
  publisherId: string;
};

/** A soft-deleted publisher or brand, as read for retiredNamesOf. */
export type RemovedRecord = {
  kind: "publisher" | "brand";
  id: string;
  name: string;
  aliases: string[];
  /** A removed brand: its publisher, followed when the brand itself has no merge pointer (a folded publisher's brands). */
  ownerPublisherId?: string | null;
};
/** A recorded merge or fold ("ispy.publisher.merged", "ispy.brand.merged", "ispy.publisher.made_brand"): from → into. */
export type MergePointer = { kind: "publisher" | "brand"; fromId: string; intoId: string };

/**
 * The old names of removed publishers and brands that were merged or folded into another record, each with the live
 * publisher it ended up in: pointers are followed through chains (A → B → C) to a live publisher, or to a live brand
 * and so its publisher. A removed record with no pointer, a chain that ends at a removed record with no pointer, or a
 * loop, has no successor and is left out (never guessed). The latest pointer of a record wins (pass them oldest first).
 */
export function retiredNamesOf(input: {
  livePublisherIds: ReadonlySet<string>;
  liveBrandPublisher: ReadonlyMap<string, string>;
  removed: readonly RemovedRecord[];
  pointers: readonly MergePointer[];
}): RetiredName[] {
  const next = new Map<string, string>();
  for (const p of input.pointers) if (p.fromId !== p.intoId) next.set(`${p.kind}:${p.fromId}`, p.intoId);
  const successor = (kind: "publisher" | "brand", id: string): string | null => {
    const seen = new Set<string>();
    let at = id;
    for (;;) {
      if (kind === "publisher" && input.livePublisherIds.has(at)) return at;
      if (kind === "brand") {
        const publisherId = input.liveBrandPublisher.get(at);
        if (publisherId) return input.livePublisherIds.has(publisherId) ? publisherId : null;
      }
      const key = `${kind}:${at}`;
      if (seen.has(key)) return null;
      seen.add(key);
      const to = next.get(key);
      if (!to) return null;
      at = to;
    }
  };
  return input.removed.flatMap((r) => {
    // A removed brand with no pointer of its own follows its publisher (removed with it by "Make it a brand of…").
    const publisherId = successor(r.kind, r.id) ?? (r.kind === "brand" && r.ownerPublisherId ? successor("publisher", r.ownerPublisherId) : null);
    const names = [r.name, ...r.aliases].filter((n) => normalizeName(n));
    return publisherId && names.length ? [{ names, publisherId }] : [];
  });
}

export type RegistryIndex = {
  publishers: RegistryPublisher[];
  publications: RegistryPublication[];
  gurus: RegistryGuru[];
  brands: RegistryBrand[];
  retired: RetiredName[];
  publisherById: Map<string, RegistryPublisher>;
  publicationById: Map<string, RegistryPublication>;
  guruById: Map<string, RegistryGuru>;
};

export function buildRegistryIndex(input: { publishers: RegistryPublisher[]; publications: RegistryPublication[]; gurus: RegistryGuru[]; brands?: RegistryBrand[]; retired?: RetiredName[] }): RegistryIndex {
  return {
    ...input,
    brands: input.brands ?? [],
    retired: input.retired ?? [],
    publisherById: new Map(input.publishers.map((p) => [p.id, p])),
    publicationById: new Map(input.publications.map((p) => [p.id, p])),
    guruById: new Map(input.gurus.map((g) => [g.id, g])),
  };
}

/**
 * The registry as one organization sees it: publishers hidden from other organizations (iSpy hideFromOtherOrgs) are
 * left out unless linked to this organization, with their publications; gurus lose links to them and drop out when
 * they belong only to hidden publishers. Org pickers, filters and every org promo's text resolution use this view,
 * so an organization never sees or links another organization's hidden publisher. Pass null for the console.
 */
export function registryForOrg(index: RegistryIndex, orgId: string | null): RegistryIndex {
  if (!orgId) return index;
  const hidden = new Set(index.publishers.filter((p) => p.hideFromOtherOrgs && p.linkedOrganizationId !== orgId).map((p) => p.id));
  if (!hidden.size) return index;
  const publications = index.publications.filter((p) => !hidden.has(p.publisherId));
  const pubIds = new Set(publications.map((p) => p.id));
  const gurus = index.gurus.flatMap((g) => {
    if (g.publisherId && hidden.has(g.publisherId)) return [];
    return [{
      ...g,
      publicationIds: g.publicationIds.filter((id) => pubIds.has(id)),
    }];
  });
  const guruIds = new Set(gurus.map((g) => g.id));
  return buildRegistryIndex({
    publishers: index.publishers.filter((p) => !hidden.has(p.id)),
    publications: publications.map((p) => ({ ...p, guruIds: p.guruIds.filter((id) => guruIds.has(id)), editorIds: p.editorIds?.filter((id) => guruIds.has(id)) })),
    gurus,
    // Brands and old names of a hidden publisher are hidden with it.
    brands: index.brands.filter((b) => !hidden.has(b.publisherId)),
    retired: index.retired.filter((r) => !hidden.has(r.publisherId)),
  });
}

/**
 * The publication a creative code's pub code names: the longest registry pub code (2+ characters) the creative code
 * starts with, among the given publishers' publications only ("AWN1XA123" → AWN1, not AWN). Two publications with
 * that code length → none.
 */
export function publicationFromCreativeCode(index: RegistryIndex, codeKey: string | null | undefined, publisherIds: readonly string[]): string | null {
  const key = (codeKey ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!key || !publisherIds.length) return null;
  const allowed = new Set(publisherIds);
  const hits = index.publications.filter((p) => allowed.has(p.publisherId) && p.code && p.code.length >= 2 && key.startsWith(p.code));
  if (!hits.length) return null;
  const longest = Math.max(...hits.map((p) => p.code!.length));
  const best = hits.filter((p) => p.code!.length === longest);
  return best.length === 1 ? best[0]!.id : null;
}

/** "The Oxford Club" / "oxford club." / "Oxford-Club" → "oxford club"; "Stansberry & Associates" → "stansberry and associates". */
export function normalizeName(value: string | null | undefined): string {
  return (value ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/^the\s+/, "")
    .replace(/\s+/g, " ");
}

/** A pub code as stored: upper case letters and digits ("tpu " → "TPU"). Empty when nothing is left. */
export function normalizePubCode(value: string | null | undefined): string {
  return (value ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 20);
}

/** Text that looks like a pub code (2–8 letters/digits, no spaces): "TPU", "xai", "AWN1". */
const looksLikeCode = (value: string) => /^[A-Za-z0-9]{2,8}$/.test(value.trim());

export type Candidate = { id: string; name: string; code?: string | null };
export type Resolution = { status: "linked" | "ambiguous" | "unmatched" | "empty"; id: string | null; candidates: Candidate[] };

const EMPTY: Resolution = { status: "empty", id: null, candidates: [] };

function decide<T extends { id: string; name: string; code?: string | null }>(matches: T[], narrowers: ((m: T) => boolean)[]): Resolution {
  let pool = matches;
  if (pool.length === 0) return { status: "unmatched", id: null, candidates: [] };
  for (const narrow of narrowers) {
    if (pool.length === 1) break;
    const narrowed = pool.filter(narrow);
    if (narrowed.length) pool = narrowed;
  }
  if (pool.length === 1) return { status: "linked", id: pool[0]!.id, candidates: [] };
  return { status: "ambiguous", id: null, candidates: pool.map((m) => ({ id: m.id, name: m.name, ...(m.code !== undefined ? { code: m.code } : {}) })) };
}

/** Names a publisher goes by: its name, its aliases and its linked organization's name. */
export const publisherNames = (p: RegistryPublisher) => [p.name, ...(p.aliases ?? []), p.organizationName ?? ""].map(normalizeName).filter(Boolean);

/**
 * The registry publisher this text names, in this order (each step only when the one before matched nothing):
 * 1. a publisher's exact name, alias or linked organization name (a domain matches its domains);
 * 2. a live brand's name or alias ("Money and Markets") → that brand's publisher;
 * 3. an old name of a publisher or brand that was merged or folded into another → the live publisher it ended up in.
 * Several matches are narrowed by the promo's organization (linked organization), then by sending domains; a group
 * only wins when nothing else matches. Matches of different publishers that nothing tells apart are ambiguous.
 */
export function resolvePublisher(index: RegistryIndex, text: string | null | undefined, hints: { orgId?: string | null; domains?: string[] } = {}): Resolution {
  const raw = (text ?? "").trim();
  const key = normalizeName(raw);
  if (!key) return EMPTY;
  const domain = raw.toLowerCase().replace(/^@/, "");
  const domains = new Set((hints.domains ?? []).map((d) => d.toLowerCase().replace(/^@/, "")));
  const narrowers = [
    (p: RegistryPublisher) => p.type !== "GROUP",
    (p: RegistryPublisher) => Boolean(hints.orgId) && p.linkedOrganizationId === hints.orgId,
    (p: RegistryPublisher) => p.domains.some((d) => domains.has(d)),
  ];
  const direct = index.publishers.filter((p) => publisherNames(p).includes(key) || (domain.includes(".") && p.domains.includes(domain)));
  if (direct.length) return decide(direct, narrowers);
  const publishersOf = (publisherIds: readonly string[]) =>
    [...new Set(publisherIds)].flatMap((id) => {
      const p = index.publisherById.get(id);
      return p ? [p] : [];
    });
  const named = (names: readonly string[]) => names.some((n) => normalizeName(n) === key);
  const viaBrand = publishersOf(index.brands.filter((b) => named([b.name, ...b.aliases])).map((b) => b.publisherId));
  if (viaBrand.length) return decide(viaBrand, narrowers);
  return decide(publishersOf(index.retired.filter((r) => named(r.names)).map((r) => r.publisherId)), narrowers);
}

/**
 * The registry publication this text names: its pub code (when the text looks like one) or its name or an alias.
 * With a publisher, only that publisher's publications count; a match under another publisher is a conflict
 * (ambiguous), never a silent cross-link.
 */
export function resolvePublication(index: RegistryIndex, text: string | null | undefined, publisherId?: string | null): Resolution {
  const raw = (text ?? "").trim();
  const key = normalizeName(raw);
  if (!key) return EMPTY;
  const code = looksLikeCode(raw) ? normalizePubCode(raw) : "";
  const matches = index.publications.filter((p) => (code && p.code === code) || [p.name, ...p.aliases].some((n) => normalizeName(n) === key));
  // A code match beats a name match ("TPU" is a code before it is anyone's alias), and a publication's own name beats
  // another's alias (umbrella products such as an all-access bundle often carry the names of what they include).
  const narrowers = [(p: RegistryPublication) => Boolean(code) && p.code === code, (p: RegistryPublication) => normalizeName(p.name) === key];
  if (publisherId) {
    const mine = matches.filter((p) => p.publisherId === publisherId);
    if (mine.length || !matches.length) return decide(mine, narrowers);
    return { status: "ambiguous", id: null, candidates: matches.map((m) => ({ id: m.id, name: m.name, code: m.code })) };
  }
  return decide(matches, narrowers);
}

/** Each name → the registry guru it names (name or alias), narrowed by the promo's publication, then publisher. */
export function resolveGurus(index: RegistryIndex, names: readonly string[], context: { publisherId?: string | null; publicationId?: string | null } = {}): { name: string; resolution: Resolution }[] {
  const seen = new Set<string>();
  const out: { name: string; resolution: Resolution }[] = [];
  for (const name of names) {
    const key = normalizeName(name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const matches = index.gurus.filter((g) => !g.contributorOnly && [g.name, ...g.aliases].some((n) => normalizeName(n) === key));
    out.push({
      name: name.trim(),
      resolution: decide(matches, [
        // The promo's own publication and publisher first; then a guru's own name beats another's alias.
        (g) => Boolean(context.publicationId) && g.publicationIds.includes(context.publicationId!),
        (g) => Boolean(context.publisherId) && g.publisherId === context.publisherId,
        (g) => normalizeName(g.name) === key,
      ]),
    });
  }
  return out;
}

/**
 * Linking a promo to a publication: its publisher always comes with it (a publication has one publisher), and its
 * guru when the publication has exactly one guru, or exactly one editor among several; otherwise they are suggested in
 * the picker instead.
 */
export function autoLinksFromPublication(index: RegistryIndex, publicationId: string): { publisherId: string | null; guruIds: string[]; suggestedGuruIds: string[] } {
  const pub = index.publicationById.get(publicationId);
  if (!pub) return { publisherId: null, guruIds: [], suggestedGuruIds: [] };
  const gurus = pub.guruIds.filter((id) => index.guruById.has(id));
  if (gurus.length === 1) return { publisherId: pub.publisherId, guruIds: gurus, suggestedGuruIds: [] };
  const editors = (pub.editorIds ?? []).filter((id) => gurus.includes(id));
  if (editors.length === 1) return { publisherId: pub.publisherId, guruIds: editors, suggestedGuruIds: gurus.filter((id) => id !== editors[0]) };
  return { publisherId: pub.publisherId, guruIds: [], suggestedGuruIds: gurus.length > 1 ? gurus : [] };
}

export const NEW_PROMO_LINK_ERRORS = {
  publisher: "Choose the promo's publisher (or its publication) from the Publications registry.",
  guru: "Choose at least one guru (the promo's editor) from the Publications registry.",
} as const;

export type NewPromoLinks = { publisherId: string; publicationId: string | null; guruIds: string[] };

/**
 * The publisher and gurus a NEW promo made by a person must have (the upload form, agents and MCP tools): a registry
 * publisher (a publication brings its own) and at least one guru (a publication with one guru, or one editor, brings
 * it when none was picked). `index` is the registry the promo's organization may see. Ids outside it are dropped.
 * System jobs (copy import, results-records, backfill) are exempt: they link what they can.
 */
export function checkNewPromoLinks(
  index: RegistryIndex,
  input: { publisherId?: string | null; publicationId?: string | null; guruIds?: readonly string[] },
): { ok: true; links: NewPromoLinks } | { ok: false; error: string } {
  const publication = input.publicationId ? index.publicationById.get(input.publicationId) : undefined;
  const auto = publication ? autoLinksFromPublication(index, publication.id) : null;
  const publisherId = auto?.publisherId ?? (input.publisherId && index.publisherById.has(input.publisherId) ? input.publisherId : null);
  if (!publisherId) return { ok: false, error: NEW_PROMO_LINK_ERRORS.publisher };
  let guruIds = [...new Set((input.guruIds ?? []).filter((id) => index.guruById.has(id)))];
  if (!guruIds.length && auto?.guruIds.length) guruIds = auto.guruIds;
  if (!guruIds.length) return { ok: false, error: NEW_PROMO_LINK_ERRORS.guru };
  return { ok: true, links: { publisherId, publicationId: publication?.id ?? null, guruIds } };
}

/**
 * The links a promo made by a system hand-off starts with (Intel email or video → Promo Analyzer, iSpy Send to
 * Analyzer), from ids the source already knows. `index` is the registry the promo's organization may see; ids outside
 * it are dropped. A publication under another publisher than the known one is a conflict and is left out (never a
 * silent cross-link); a publication alone brings its publisher. Experts link only by exact name or alias among that
 * publisher's own gurus (its publisher, or the publisher of one of its publications); with no publisher, none link.
 * When the source named no expert, a publication with one guru (or one editor) brings it; when it named experts and
 * none matched, no guru is linked (never the publication's default editor in place of the named one) and the names
 * are returned in `unmatchedExperts` for the review list. Never a new registry record.
 */
export function handoffLinks(
  index: RegistryIndex,
  input: { publisherId?: string | null; publicationId?: string | null; experts?: readonly string[] },
): { publisherId: string | null; publicationId: string | null; guruIds: string[]; unmatchedExperts: { name: string; candidates: Candidate[] }[] } {
  let publisherId = input.publisherId && index.publisherById.has(input.publisherId) ? input.publisherId : null;
  const publication = input.publicationId ? index.publicationById.get(input.publicationId) : undefined;
  const publicationId = publication && (!publisherId || publication.publisherId === publisherId) ? publication.id : null;
  if (!publisherId && publication && publicationId) publisherId = publication.publisherId;
  const guruIds: string[] = [];
  const unmatchedExperts: { name: string; candidates: Candidate[] }[] = [];
  const own = publisherId ? index.gurus.filter((g) => guruPublisherIds(index, g).has(publisherId!)) : [];
  // With no publisher nothing links: every named expert goes to review.
  for (const { name, resolution } of resolveGurus({ ...index, gurus: own }, input.experts ?? [], { publisherId, publicationId })) {
    if (resolution.id) {
      if (!guruIds.includes(resolution.id)) guruIds.push(resolution.id);
    } else unmatchedExperts.push({ name, candidates: resolution.candidates });
  }
  const named = guruIds.length > 0 || unmatchedExperts.length > 0;
  if (!named && publicationId) guruIds.push(...autoLinksFromPublication(index, publicationId).guruIds);
  return { publisherId, publicationId, guruIds, unmatchedExperts };
}

// ---------------------------------------------------------------------------------------------------------
// Cascading options: every publisher / publication / guru picker and filter.

export type RegistrySelection = { publisherId: string; publicationId: string; guruId: string };
export type RegistryOption = { id: string; label: string };
export type RegistryOptions = {
  /** The selection after the cascade: a publication sets its publisher. */
  selection: RegistrySelection;
  publishers: RegistryOption[];
  publications: RegistryOption[];
  gurus: RegistryOption[];
};

/** The publishers a guru belongs to: its own and its publications' publishers. */
export const guruPublisherIds = (index: RegistryIndex, g: RegistryGuru) =>
  new Set([g.publisherId, ...g.publicationIds.map((id) => index.publicationById.get(id)?.publisherId)].filter((x): x is string => Boolean(x)));

export const publicationLabel = (p: Pick<RegistryPublication, "name" | "code">) => (p.code ? `${p.name} (${p.code})` : p.name);
const byLabel = (a: RegistryOption, b: RegistryOption) => a.label.localeCompare(b.label, "en", { sensitivity: "base" });

/**
 * The options of the three pickers for a selection, from the registry relations only:
 * - a publisher limits publications and gurus to its own;
 * - a publication sets its publisher and limits gurus to those linked to it;
 * - a guru limits publications to its own and publishers to its publishers.
 * `within` (optional) keeps only records that appear somewhere (e.g. on a promo in the directory's scope). A
 * selected record always stays in its own list so the picker can show it.
 */
export function cascadeOptions(
  index: RegistryIndex,
  input: Partial<RegistrySelection>,
  within?: { publisherIds?: ReadonlySet<string>; publicationIds?: ReadonlySet<string>; guruIds?: ReadonlySet<string> },
): RegistryOptions {
  const publication = input.publicationId ? index.publicationById.get(input.publicationId) : undefined;
  const guru = input.guruId ? index.guruById.get(input.guruId) : undefined;
  const publisherId = publication?.publisherId ?? (input.publisherId && index.publisherById.has(input.publisherId) ? input.publisherId : "");
  const selection: RegistrySelection = { publisherId, publicationId: publication?.id ?? "", guruId: guru?.id ?? "" };

  const guruPublishers = guru ? guruPublisherIds(index, guru) : null;
  const publishers = index.publishers.filter(
    (p) => p.id === publisherId || (p.type !== "GROUP" && (!guruPublishers || guruPublishers.has(p.id)) && (!within?.publisherIds || within.publisherIds.has(p.id))),
  );
  const publications = index.publications.filter(
    (p) =>
      p.id === selection.publicationId ||
      ((!publisherId || p.publisherId === publisherId) && (!guru || guru.publicationIds.includes(p.id)) && (!within?.publicationIds || within.publicationIds.has(p.id))),
  );
  const publisherPubIds = publisherId ? new Set(index.publications.filter((p) => p.publisherId === publisherId).map((p) => p.id)) : null;
  const gurus = index.gurus.filter((g) => {
    if (g.id === selection.guruId) return true;
    // Contributors are support staff: never offered in guru menus.
    if (g.contributorOnly) return false;
    if (within?.guruIds && !within.guruIds.has(g.id)) return false;
    if (publication) return publication.guruIds.includes(g.id);
    if (publisherId) return g.publisherId === publisherId || g.publicationIds.some((id) => publisherPubIds!.has(id));
    return true;
  });
  return {
    selection,
    publishers: publishers.map((p) => ({ id: p.id, label: p.name })).sort(byLabel),
    publications: publications.map((p) => ({ id: p.id, label: publicationLabel(p) })).sort(byLabel),
    gurus: gurus.map((g) => ({ id: g.id, label: g.name })).sort(byLabel),
  };
}

// ---------------------------------------------------------------------------------------------------------
// Promo type (front-end / back-end): who decides.

export type BucketSource = "staff" | "publication" | "promo_type" | "jev";
export const BUCKET_SOURCES: readonly BucketSource[] = ["staff", "publication", "promo_type", "jev"];
export const BUCKET_SOURCE_LABEL: Record<BucketSource, string> = {
  staff: "set by staff",
  publication: "from its publication",
  promo_type: "from promo type",
  jev: "Jev guess",
};

/** The Analyzer's promo type as a bucket ("Front-end" / "Backend" / "Mega-Bundle"), or null. */
export function bucketOfPromoType(promoType: string | null | undefined): PromoBucket | null {
  const t = (promoType ?? "").toLowerCase().replace(/[^a-z]/g, "");
  if (t.startsWith("frontend")) return "front_end";
  if (t.startsWith("backend") || t.includes("mega")) return "back_end";
  return null;
}

const asBucket = (v: string | null | undefined): PromoBucket | null => (v === "front_end" || v === "back_end" ? v : null);
const asSource = (v: string | null | undefined): BucketSource | null => (BUCKET_SOURCES as readonly string[]).includes(v ?? "") ? (v as BucketSource) : null;

/**
 * The promo's type, in this order: a person's explicit override on the promo → its publication's funnel → the
 * Analyzer promo type → Jev's stored guess (last resort) → unknown. A stored bucket with no source counts as a
 * person's (it predates the source column).
 *
 * `publicationFunnel` is the publication's type key; `types` maps it to a Promo Model bucket (Front-end → front_end).
 * A type that is its own group (Pro) or not graded wins over everything, staff overrides included: its promos get no
 * bucket ({ bucket: null, source: "publication" }), so they are never counted as front-end or back-end.
 */
export function resolvePromoType(
  promo: { bucket: string | null; bucketSource: string | null; promoType: string | null },
  publicationFunnel: string | null | undefined,
  types: readonly PublicationType[] = DEFAULT_PUBLICATION_TYPES,
): { bucket: PromoBucket | null; source: BucketSource | null } {
  if (isUngradedType(types, publicationFunnel)) return { bucket: null, source: "publication" };
  const stored = asBucket(promo.bucket);
  const source = asSource(promo.bucketSource);
  if (stored && (source === "staff" || source === null)) return { bucket: stored, source: "staff" };
  const funnel = modelBucketOf(types, publicationFunnel) ?? asBucket(publicationFunnel);
  if (funnel) return { bucket: funnel, source: "publication" };
  const typed = bucketOfPromoType(promo.promoType);
  if (typed) return { bucket: typed, source: "promo_type" };
  if (stored && source === "jev") return { bucket: stored, source: "jev" };
  return { bucket: null, source: null };
}

/** At most this many options per picker; a search narrows them. */
export const PICKER_LIMIT = 200;

/**
 * The record pickers' options: cascadeOptions, narrowed by a search (name, alias or pub code) and capped. Selected
 * records always stay. `truncated` says a list was cut.
 */
export function pickerOptions(index: RegistryIndex, selection: Partial<RegistrySelection> & { guruIds?: string[] }, q = "", limit = PICKER_LIMIT): RegistryOptions & { truncated: boolean } {
  const cascade = cascadeOptions(index, selection);
  const key = normalizeName(q);
  const keep = new Set([cascade.selection.publisherId, cascade.selection.publicationId, cascade.selection.guruId, ...(selection.guruIds ?? [])].filter(Boolean));
  const aliasesOf = (id: string) => index.publicationById.get(id)?.aliases ?? index.guruById.get(id)?.aliases ?? [];
  const match = (o: RegistryOption) => !key || keep.has(o.id) || [o.label, ...aliasesOf(o.id)].some((n) => normalizeName(n).includes(key));
  let truncated = false;
  const cap = (list: RegistryOption[]) => {
    const hit = list.filter(match);
    if (hit.length <= limit) return hit;
    truncated = true;
    return [...hit.filter((o) => keep.has(o.id)), ...hit.filter((o) => !keep.has(o.id)).slice(0, limit)];
  };
  return { selection: cascade.selection, publishers: cap(cascade.publishers), publications: cap(cascade.publications), gurus: cap(cascade.gurus), truncated };
}

/**
 * The upload form's registry pickers (ui/new-promo-registry.tsx): publishers (not groups), publications with their
 * publisher, gurus and editors, and gurus with every publisher they belong to, sorted by name. `index`: the registry
 * the organization may see (orgRegistry).
 */
export function newPromoPickerData(index: RegistryIndex): {
  publishers: RegistryOption[];
  publications: (RegistryOption & { publisherId: string; guruIds: string[]; editorIds: string[] })[];
  gurus: (RegistryOption & { publisherIds: string[] })[];
} {
  const withPublications = new Set(index.publications.map((p) => p.publisherId));
  return {
    publishers: index.publishers.filter((p) => p.type !== "GROUP" || withPublications.has(p.id)).map((p) => ({ id: p.id, label: p.name })).sort(byLabel),
    publications: index.publications
      .map((p) => ({ id: p.id, label: publicationLabel(p), publisherId: p.publisherId, guruIds: p.guruIds, editorIds: p.editorIds ?? [] }))
      .sort(byLabel),
    gurus: index.gurus.map((g) => ({ id: g.id, label: g.name, publisherIds: [...guruPublisherIds(index, g)] })).sort(byLabel),
  };
}
