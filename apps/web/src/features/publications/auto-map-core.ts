import { normalizeName, normalizePubCode } from "../promo-model/registry-core";
import { majorityFunnel, type MappedProduct } from "../promo-model/reporting-products";
import type { PromoBucket } from "../promo-model/view-types";
import { normalizeGuruRole } from "./guru-roles";

/**
 * publications.auto-map, the pure part: decide, from a snapshot of the registry, which guru publishers, guru roles and
 * publication pub codes can be set with high confidence, and what goes to the "Needs mapping" review list. No database
 * here (auto-map.ts loads the snapshot and applies the plan). Rules (docs/DATA-MODEL.md "Guru roles and auto-mapping"):
 *
 * 1. Guru role: a contributor link (set automatically, never a person's) becomes editor when the publication's
 *    Publication Setup record lists the guru as its lead or co-editor; when the guru's name is in the publication's
 *    name or an alias ("Ian King's Profits Reserve", "The Skousen Report"); or when the guru is the only guru on it.
 *    Roles are never downgraded.
 * 2. Guru publisher (none set, not cleared by a person): one publisher per guru. Links to one publisher's
 *    publications → that publisher. Several → the one with the most links, editor links counting double; a true tie
 *    at the top, or a top publisher with fewer than 2 links, goes to review.
 * 3. Curated (curated-gurus.json): a guru still without a publisher takes its curated publisher when its links are not
 *    a majority for another publisher and that publisher exists.
 * 4. Pub code (none set): the one distinct editorial pub code across the publication's lists, when no other
 *    publication of the publisher has (or would take) it. Publications linked to Publication Setup are left to the
 *    Setup sync.
 * 5. Pub code from Reporting (none set): the one item code of the Reporting products (promo-model/reporting-products.ts)
 *    whose affiliate is the publication's publisher and whose item name is its name or an alias, when no other
 *    publication of the publisher has (or would take) it, the list code (4) does not disagree, and its Publication
 *    Setup record (if any) has no other code.
 * 6. Funnel (none set): the pub type (FRONTEND / BACKEND) most of its matched Reporting sales rows say.
 * Reporting products that match no publication (or several) under a known publisher, and affiliates that match no
 * publisher, go to Needs mapping with their sales-row counts.
 */

export type MapGuru = { id: string; name: string; aliases: string[]; feed: string; publisherId: string | null; publisherSource: string | null; isIgnored: boolean };
export type MapPublication = {
  id: string; name: string; aliases: string[]; publisherId: string; code: string | null; linkedCalendarPublicationId: string | null; listCodes: string[]; lists: string[];
  /** Its funnel (front_end / back_end); undefined when not loaded (the funnel rule is skipped). */
  funnel?: string | null;
  /** Its Publication Setup record's code, when linked. */
  setupCode?: string | null;
};
export type MapPublisher = { id: string; name: string; feed: string };
export type MapLink = { guruId: string; publicationId: string; role: string; source: string };
/** A Publication Setup editor link, on the registry publication its record is linked to. */
export type MapSetupEditor = { guruId: string; publicationId: string; role: string };
export type CuratedGuru = { name: string; aliases?: string[]; publisher: string };

export type MapSnapshot = {
  gurus: MapGuru[]; publications: MapPublication[]; publishers: MapPublisher[]; links: MapLink[]; setupEditors: MapSetupEditor[]; guruLists?: Map<string, string[]>;
  /** Reporting products already matched to the registry (reporting-products.ts mapProducts). */
  reporting?: MappedProduct[];
};

export type RoleReason = "setup_editor" | "name_in_publication" | "only_guru";
export type PublisherReason = "single_publisher" | "most_links" | "curated";
export type GuruReviewReason = "tie" | "too_few_links" | "no_links" | "curated_contradicted" | "curated_publisher_missing";
export type PublicationReviewReason = "no_list_codes" | "several_codes" | "code_clash" | "setup_linked" | "reporting_several_codes" | "reporting_disagrees";
export type CodeSource = "lists" | "reporting";

/** Links per publisher for one guru (the evidence shown on the review list and in audits). */
export type PublisherEvidence = { publisherId: string; name: string; links: number; editorLinks: number; weight: number };

export type RoleChange = { guruId: string; publicationId: string; reason: RoleReason };
export type PublisherChange = { guruId: string; publisherId: string; source: "auto" | "curated"; reason: PublisherReason; evidence: PublisherEvidence[] };
export type CodeChange = { publicationId: string; publisherId: string; code: string; source: CodeSource; /** Reporting: the sales rows behind it. */ salesRows?: number };
export type FunnelChange = { publicationId: string; funnel: PromoBucket; frontRows: number; backRows: number };
export type GuruReview = { guruId: string; name: string; reason: GuruReviewReason; suggestion: { publisherId: string; name: string; source: "links" | "curated" } | null; evidence: PublisherEvidence[]; lists: string[] };
export type PublicationReview = {
  publicationId: string; name: string; publisherId: string; reason: PublicationReviewReason; suggestion: string | null; listCodes: string[]; lists: string[];
  /** Reporting products named like it: their item codes and sales rows. */
  reporting?: { codes: string[]; rows: number };
};
/** A Reporting product under a known publisher that matches no registry publication, or several. */
export type ProductReview = { affiliate: string; itemCode: string; itemName: string; publisherId: string; reason: "no_publication" | "ambiguous_publication"; rows: number; candidates: string[] };
/** A Reporting affiliate that matches no registry publisher (or several): staff add the alias in Publications. */
export type AffiliateReview = { affiliate: string; isAffiliate: boolean; reason: "unmatched" | "ambiguous"; rows: number; products: number; suggestion: { id: string; name: string } | null; candidates: { id: string; name: string }[] };

export type MapPlan = {
  roles: RoleChange[]; publishers: PublisherChange[]; codes: CodeChange[]; funnels: FunnelChange[];
  reviewGurus: GuruReview[]; reviewPublications: PublicationReview[]; reviewProducts: ProductReview[]; reviewAffiliates: AffiliateReview[]; curatedOverridden: number;
};

/** Surnames that are also everyday words: never enough on their own to make a guru a publication's editor. */
const COMMON_WORDS = new Set([
  "green", "king", "brown", "gold", "white", "black", "young", "rich", "cash", "money", "banks", "price", "wise", "bull", "bear", "fox", "stone", "wolf", "hill", "best", "love", "power", "street", "wall", "trader",
  "market", "smart", "bond", "silver", "free", "hunter", "fisher", "miller", "turner", "baker", "cook", "long", "short", "little", "strong", "early", "rule", "edge", "alpha", "daily", "weekly",
]);

const tokens = (value: string) => normalizeName(value).split(" ").filter(Boolean);

/** Does the token run `needle` appear in `hay` at a word boundary? */
function containsRun(hay: string[], needle: string[]): boolean {
  if (!needle.length || needle.length > hay.length) return false;
  for (let i = 0; i + needle.length <= hay.length; i += 1) if (needle.every((t, j) => hay[i + j] === t)) return true;
  return false;
}

/** The surname a guru goes by (the last word of its name), when it is distinctive enough to stand alone. */
export function distinctiveSurname(name: string): string | null {
  const t = tokens(name);
  const last = t[t.length - 1];
  return t.length >= 2 && last && last.length >= 4 && !COMMON_WORDS.has(last) ? last : null;
}

/**
 * The guru's name in a publication name: the full name (or a two-word alias) anywhere, or the distinctive surname as
 * the name's first word or in the possessive, when no other guru on the publication shares that surname.
 */
export function nameInPublication(guru: { name: string; aliases: string[] }, publicationNames: string[], otherGuruNames: string[]): boolean {
  const pubs = publicationNames.map(tokens).filter((t) => t.length);
  const fulls = [guru.name, ...guru.aliases].map(tokens).filter((t) => t.length >= 2);
  if (pubs.some((p) => fulls.some((f) => containsRun(p, f)))) return true;
  const surname = distinctiveSurname(guru.name);
  if (!surname) return false;
  if (otherGuruNames.some((n) => tokens(n).includes(surname))) return false;
  return pubs.some((p) => p[0] === surname || p.some((t, i) => t === surname && p[i + 1] === "s"));
}

/** Evidence per publisher from a guru's links (editor links count double), heaviest first, then by name. */
export function publisherEvidence(links: readonly { publicationId: string; role: string }[], pubById: ReadonlyMap<string, MapPublication>, publisherById: ReadonlyMap<string, MapPublisher>): PublisherEvidence[] {
  const by = new Map<string, PublisherEvidence>();
  for (const l of links) {
    const pub = pubById.get(l.publicationId);
    const publisher = pub ? publisherById.get(pub.publisherId) : undefined;
    if (!pub || !publisher) continue;
    const e = by.get(publisher.id) ?? { publisherId: publisher.id, name: publisher.name, links: 0, editorLinks: 0, weight: 0 };
    const editor = normalizeGuruRole(l.role) === "editor";
    e.links += 1;
    e.editorLinks += editor ? 1 : 0;
    e.weight += editor ? 2 : 1;
    by.set(publisher.id, e);
  }
  return [...by.values()].sort((a, b) => b.weight - a.weight || b.links - a.links || a.name.localeCompare(b.name));
}

/** Rule 2 on the evidence: the publisher to set, or why not. */
export function decidePublisher(evidence: readonly PublisherEvidence[]): { publisherId: string; reason: "single_publisher" | "most_links" } | { reason: "tie" | "too_few_links" | "no_links" } {
  const [top, second] = evidence;
  if (!top) return { reason: "no_links" };
  if (!second) return { publisherId: top.publisherId, reason: "single_publisher" };
  if (top.weight === second.weight) return { reason: "tie" };
  if (top.links < 2) return { reason: "too_few_links" };
  return { publisherId: top.publisherId, reason: "most_links" };
}

/** Curated entries by normalized name and alias (a name listed twice with different publishers is dropped). */
export function curatedIndex(curated: readonly CuratedGuru[]): Map<string, string> {
  const out = new Map<string, string>();
  const bad = new Set<string>();
  for (const c of curated)
    for (const n of [c.name, ...(c.aliases ?? [])]) {
      const k = normalizeName(n);
      if (!k) continue;
      if (out.has(k) && out.get(k) !== c.publisher) bad.add(k);
      out.set(k, c.publisher);
    }
  for (const k of bad) out.delete(k);
  return out;
}

/** May the job set this guru's publisher? Only when none is set and a person did not clear it. */
export const guruIsOpen = (g: MapGuru) => !g.isIgnored && !g.publisherId && g.publisherSource !== "staff";

export function planAutoMap(snap: MapSnapshot, curated: readonly CuratedGuru[] = []): MapPlan {
  const plan: MapPlan = { roles: [], publishers: [], codes: [], funnels: [], reviewGurus: [], reviewPublications: [], reviewProducts: [], reviewAffiliates: [], curatedOverridden: 0 };
  const pubById = new Map(snap.publications.map((p) => [p.id, p]));
  const publisherById = new Map(snap.publishers.map((p) => [p.id, p]));
  const guruById = new Map(snap.gurus.map((g) => [g.id, g]));
  const links = snap.links.filter((l) => pubById.has(l.publicationId) && guruById.has(l.guruId)).map((l) => ({ ...l }));
  const linksOfPub = new Map<string, typeof links>();
  const linksOfGuru = new Map<string, typeof links>();
  for (const l of links) {
    (linksOfPub.get(l.publicationId) ?? linksOfPub.set(l.publicationId, []).get(l.publicationId)!).push(l);
    (linksOfGuru.get(l.guruId) ?? linksOfGuru.set(l.guruId, []).get(l.guruId)!).push(l);
  }
  const setupEditor = new Set(snap.setupEditors.filter((e) => normalizeGuruRole(e.role) === "editor").map((e) => `${e.guruId}:${e.publicationId}`));

  // 1. Roles (before publishers: an upgraded link weighs double).
  for (const l of links) {
    if (l.role !== "contributor" || l.source === "staff") continue;
    const pub = pubById.get(l.publicationId)!;
    const guru = guruById.get(l.guruId)!;
    const others = (linksOfPub.get(l.publicationId) ?? []).filter((o) => o.guruId !== l.guruId);
    let reason: RoleReason | null = null;
    if (setupEditor.has(`${l.guruId}:${l.publicationId}`)) reason = "setup_editor";
    else if (nameInPublication(guru, [pub.name, ...pub.aliases], others.map((o) => guruById.get(o.guruId)!.name))) reason = "name_in_publication";
    else if (others.length === 0) reason = "only_guru";
    if (reason) {
      plan.roles.push({ guruId: l.guruId, publicationId: l.publicationId, reason });
      l.role = "editor";
    }
  }

  // 2 and 3. Publishers.
  const curatedByName = curatedIndex(curated);
  const publisherByName = new Map<string, MapPublisher[]>();
  for (const p of snap.publishers) {
    const k = `${p.feed}:${normalizeName(p.name)}`;
    publisherByName.set(k, [...(publisherByName.get(k) ?? []), p]);
  }
  for (const g of snap.gurus) {
    if (!guruIsOpen(g)) continue;
    const evidence = publisherEvidence(linksOfGuru.get(g.id) ?? [], pubById, publisherById);
    const decision = decidePublisher(evidence);
    const curatedName = [g.name, ...g.aliases].map((n) => curatedByName.get(normalizeName(n))).find(Boolean);
    const matches = curatedName ? (publisherByName.get(`${g.feed}:${normalizeName(curatedName)}`) ?? []) : [];
    const curatedPublisher = matches.length === 1 ? matches[0]! : null;
    const lists = snap.guruLists?.get(g.id) ?? [];
    if ("publisherId" in decision) {
      if (curatedPublisher && curatedPublisher.id !== decision.publisherId) plan.curatedOverridden += 1;
      plan.publishers.push({ guruId: g.id, publisherId: decision.publisherId, source: "auto", reason: decision.reason, evidence });
      continue;
    }
    if (curatedName) {
      if (!curatedPublisher) {
        plan.reviewGurus.push({ guruId: g.id, name: g.name, reason: "curated_publisher_missing", suggestion: null, evidence, lists });
        continue;
      }
      const total = evidence.reduce((n, e) => n + e.weight, 0);
      const majority = evidence.find((e) => e.weight * 2 > total);
      if (majority && majority.publisherId !== curatedPublisher.id) {
        plan.reviewGurus.push({ guruId: g.id, name: g.name, reason: "curated_contradicted", suggestion: { publisherId: curatedPublisher.id, name: curatedPublisher.name, source: "curated" }, evidence, lists });
        continue;
      }
      plan.publishers.push({ guruId: g.id, publisherId: curatedPublisher.id, source: "curated", reason: "curated", evidence });
      continue;
    }
    const top = evidence[0];
    plan.reviewGurus.push({ guruId: g.id, name: g.name, reason: decision.reason, suggestion: top && decision.reason === "too_few_links" ? { publisherId: top.publisherId, name: top.name, source: "links" } : null, evidence, lists });
  }

  // 4. Pub codes: from the publication's lists, then from Reporting's products (5).
  const taken = new Set(snap.publications.filter((p) => p.code).map((p) => `${p.publisherId}:${p.code}`));
  const wanted = new Map<string, { pub: MapPublication; source: CodeSource; rows: number }[]>();
  const want = (p: MapPublication, code: string, source: CodeSource, rows = 0) => {
    const k = `${p.publisherId}:${code}`;
    wanted.set(k, [...(wanted.get(k) ?? []), { pub: p, source, rows }]);
  };
  const products = (snap.reporting ?? []).filter((m) => m.publisherId);
  const inScope = new Set(snap.publishers.map((p) => p.id));
  for (const p of snap.publications) {
    if (p.code) continue;
    const codes = [...new Set(p.listCodes.map(normalizePubCode).filter(Boolean))].sort();
    let listReview: { reason: PublicationReviewReason; suggestion: string | null } | null = null;
    let listCode: string | null = null;
    if (codes.length === 0) listReview = { reason: "no_list_codes", suggestion: null };
    else if (codes.length > 1) listReview = { reason: "several_codes", suggestion: null };
    else if (p.linkedCalendarPublicationId) listReview = { reason: "setup_linked", suggestion: codes[0]! };
    else if (taken.has(`${p.publisherId}:${codes[0]}`)) listReview = { reason: "code_clash", suggestion: codes[0]! };
    else listCode = codes[0]!;

    // 5. Reporting: products of this publisher named like this publication (name or alias), not another's code.
    const named = products.filter((m) => m.publisherId === p.publisherId && m.byName.length === 1 && m.byName[0] === p.id && m.code);
    const clean = named.filter((m) => !m.byCode.length);
    const reportingCodes = [...new Set(clean.map((m) => m.code))].sort();
    const reportingRows = named.reduce((n, m) => n + m.rows, 0);
    const reporting = named.length ? { codes: [...new Set(named.map((m) => m.code))].sort(), rows: reportingRows } : undefined;
    const review = (reason: PublicationReviewReason, suggestion: string | null) =>
      plan.reviewPublications.push({ publicationId: p.id, name: p.name, publisherId: p.publisherId, reason, suggestion, listCodes: codes, lists: p.lists, ...(reporting ? { reporting } : {}) });

    if (reportingCodes.length === 1) {
      const code = reportingCodes[0]!;
      const rows = clean.reduce((n, m) => n + m.rows, 0);
      if (listCode && listCode !== code) review("reporting_disagrees", code);
      else if (p.linkedCalendarPublicationId && p.setupCode && normalizePubCode(p.setupCode) !== code) review("setup_linked", code);
      else if (taken.has(`${p.publisherId}:${code}`)) review("code_clash", code);
      else want(p, code, "reporting", rows);
      continue;
    }
    if (reportingCodes.length > 1) {
      review("reporting_several_codes", null);
      continue;
    }
    // Named like this publication, but its item code is another publication's: a person decides.
    if (named.length && !listCode) {
      review("code_clash", named[0]!.code);
      continue;
    }
    if (listCode) want(p, listCode, "lists");
    else review(listReview!.reason, listReview!.suggestion);
  }
  for (const [k, entries] of wanted) {
    const code = k.slice(k.indexOf(":") + 1);
    if (entries.length === 1) {
      const e = entries[0]!;
      plan.codes.push({ publicationId: e.pub.id, publisherId: e.pub.publisherId, code, source: e.source, ...(e.source === "reporting" ? { salesRows: e.rows } : {}) });
    } else for (const e of entries) plan.reviewPublications.push({ publicationId: e.pub.id, name: e.pub.name, publisherId: e.pub.publisherId, reason: "code_clash", suggestion: code, listCodes: e.source === "lists" ? [code] : [], lists: e.pub.lists });
  }

  // 6. Funnel (only when empty): the pub type most of its Reporting sales rows say.
  for (const p of snap.publications) {
    if (p.funnel !== null) continue;
    const mine = products.filter((m) => m.publicationId === p.id);
    const frontRows = mine.reduce((n, m) => n + m.frontRows, 0);
    const backRows = mine.reduce((n, m) => n + m.backRows, 0);
    const funnel = majorityFunnel(frontRows, backRows);
    if (funnel) plan.funnels.push({ publicationId: p.id, funnel, frontRows, backRows });
  }

  // Needs mapping: Reporting products under a known publisher that match no publication (or several), and affiliates
  // that match no publisher, with their sales-row counts.
  for (const m of products) {
    if (m.status === "matched" || !inScope.has(m.publisherId!)) continue;
    plan.reviewProducts.push({ affiliate: m.affiliate, itemCode: m.itemCode, itemName: m.itemName, publisherId: m.publisherId!, reason: m.status as "no_publication" | "ambiguous_publication", rows: m.rows, candidates: m.byCode.length ? m.byCode : m.byName });
  }
  const affiliates = new Map<string, AffiliateReview>();
  for (const m of snap.reporting ?? []) {
    if (m.publisherId) continue;
    const k = normalizeName(m.affiliateName);
    const a = affiliates.get(k) ?? { affiliate: m.affiliateName || m.affiliate, isAffiliate: m.isAffiliate, reason: m.status === "ambiguous_publisher" ? "ambiguous" : "unmatched", rows: 0, products: 0, suggestion: m.suggestion, candidates: m.publisherCandidates.map((c) => ({ id: c.id, name: c.name })) };
    a.rows += m.rows;
    a.products += 1;
    a.isAffiliate ||= m.isAffiliate;
    affiliates.set(k, a);
  }
  plan.reviewAffiliates = [...affiliates.values()].sort((a, b) => b.rows - a.rows || a.affiliate.localeCompare(b.affiliate));
  plan.reviewProducts.sort((a, b) => b.rows - a.rows || a.itemName.localeCompare(b.itemName));
  return plan;
}

export const GURU_REVIEW_LABELS: Record<GuruReviewReason, string> = {
  tie: "Tie between publishers",
  too_few_links: "Too few links to decide",
  no_links: "No publications linked",
  curated_contradicted: "Suggestion contradicts its links",
  curated_publisher_missing: "Suggested publisher not in the registry",
};

export const PUBLICATION_REVIEW_LABELS: Record<PublicationReviewReason, string> = {
  no_list_codes: "Its lists have no pub code",
  several_codes: "Its lists use several codes",
  code_clash: "Another publication of the publisher has this code",
  setup_linked: "Set it in Publication Setup",
  reporting_several_codes: "Reporting sells it under several codes",
  reporting_disagrees: "Its lists and Reporting use different codes",
};
