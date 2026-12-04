import { randomUUID } from "node:crypto";
import { appendPlatformAudit, type Prisma } from "@pubcommand/db";
import { ispyDb, type IspyTx } from "../ispy/db";
import { aliasesToAdd, deleteDuplicateInboxes, mergeBrandInto, mergeGuruInto, mergeListInto, mergePublicationInto, mergePublisherInto } from "../ispy/merge";
import { pushRegistryToSetup, warningText } from "../ispy/setup-sync";
import { clearRegistryCache, recheckReviewsNamed, refreshPromoTypes } from "../promo-model/registry-links";
import { scheduleRecordNotes } from "./brain-notes";
import { clearRecordDirectoryCache } from "./records";

/**
 * Merging duplicates from a list: console → Publications → Publishers, Brands, Publications, Gurus, and iSpy → Lists.
 * Tick two or more rows, "Merge N…": a popup lists them with their facts and counts, the person picks the one to KEEP
 * (the default is the one linked to an organization / PubCommand brand / Publication Setup record, then the one with
 * the most promos and emails), sees what moves into it, and confirms. Every other selected record is merged into the
 * keeper, one at a time (the smallest first), each in its own transaction; the run stops at the first refusal or
 * error and says which.
 *
 * The rules (planMerge, checked again when merging):
 * - publishers (mergePublisherInto): never two different organizations; one linked to an organization must be the
 *   keeper; a group and a publisher do not merge; the keeper cannot sit in the group of one being merged away.
 * - brands (mergeBrandInto): only brands of the same publisher; never two different PubCommand brands.
 * - publications (mergePublicationInto): never two different Publication Setup records, organizations or PubCommand
 *   brands; under different publishers,
 *   an explicit tick ("also moves … to <publisher>"). The keeper keeps its pub code (it takes one only when it has
 *   none); other codes are reported, not kept (aliases hold names, not codes).
 * - every kind: never across feeds (a publication or list counts its publisher's feed); checked again on the live rows
 *   inside each merge's transaction, so a stale plan never merges.
 * - gurus (mergeGuruInto): only gurus of the same feed. The keeper keeps its publisher (or takes one when it has none).
 * - lists (mergeListInto): never two different Publication Setup records; lists of different publications need a tick.
 *
 * Never a hard delete and no Undo: the merged records are soft-deleted (gurus ignored), so they can be recovered by
 * hand. Each merged record is audited on the platform (`ispy.<kind>.merged`, target the merged record, metadata
 * { into, moved, batch }); the registry and directory caches are cleared and the Brain notes of the keeper and the
 * merged records are rewritten (bounded; the nightly sync does the rest). The caller checks platform.ispy.manage.
 */

export const MERGE_KINDS = ["publisher", "brand", "publication", "guru", "list"] as const;
export type MergeKind = (typeof MERGE_KINDS)[number];
export const isMergeKind = (v: unknown): v is MergeKind => MERGE_KINDS.includes(v as MergeKind);

/** At most this many records in one merge. */
export const MAX_MERGE = 25;
/** Brain notes rewritten right away. */
const NOTE_LIMIT = 40;

export const MERGE_TARGET: Record<MergeKind, string> = { publisher: "ispy_publisher", brand: "ispy_brand", publication: "ispy_publication", guru: "ispy_guru", list: "ispy_list" };

const NOUN: Record<MergeKind, [string, string]> = {
  publisher: ["publisher", "publishers"],
  brand: ["brand", "brands"],
  publication: ["publication", "publications"],
  guru: ["guru", "gurus"],
  list: ["list", "lists"],
};

export type MergeCount = { label: string; n: number; plural?: string };

export type MergeRecord = {
  id: string;
  name: string;
  /** Short facts: its publisher, organization, pub code, Publication Setup link. */
  facts: string[];
  counts: MergeCount[];
};

export type MergePlan = {
  kind: MergeKind;
  records: MergeRecord[];
  keeperId: string;
  /** The keeper suggested when none is picked. */
  defaultKeeperId: string;
  /** What moves into the keeper, summed over the others. */
  moves: MergeCount[];
  /** Names the keeper will also go by (aliases; a list's synonyms). */
  aliasesAdded: string[];
  /** Things to know (codes not kept, a publisher taken…). */
  notes: string[];
  /** Why this merge cannot be done (then nothing is merged). */
  refusal: string | null;
  /** A tick the person must give first (records under different parents), or null. */
  ack: string | null;
};

/** The facts the rules need, per record. */
export type MergeRow = {
  id: string;
  name: string;
  aliases: string[];
  facts: string[];
  counts: MergeCount[];
  /** Linked to an organization / PubCommand brand / Publication Setup record: the natural keeper. */
  linked: boolean;
  /** Promos + emails (+ links): the bigger record is the default keeper among equals. */
  weight: number;
  parentId: string | null;
  parentName: string | null;
  /** publisher: organization; brand: PubCommand brand; publication and list: Publication Setup record. */
  linkId: string | null;
  linkName: string | null;
  code?: string | null;
  feed?: string;
  /** publication: its organization and PubCommand brand links (with names, for the refusal). */
  orgId?: string | null;
  orgName?: string | null;
  pcBrandId?: string | null;
  pcBrandName?: string | null;
  type?: string;
  groupId?: string | null;
  publisherId?: string | null;
  publisherName?: string | null;
};

const distinct = (values: (string | null | undefined)[]) => [...new Set(values.filter((x): x is string => Boolean(x)))];
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
const countMap = <T extends { _count: { _all: number } }>(rows: T[], key: (r: T) => string | null) => new Map(rows.map((r) => [key(r) ?? "", r._count._all]));

export async function loadRows(tx: IspyTx, kind: MergeKind, ids: string[]): Promise<MergeRow[]> {
  if (kind === "publisher") {
    const rows = await tx.ispyPublisher.findMany({ where: { id: { in: ids }, deletedAt: null }, select: { id: true, name: true, aliases: true, type: true, feed: true, parentId: true, parent: { select: { name: true } }, linkedOrganizationId: true } });
    const orgIds = rows.map((r) => r.linkedOrganizationId).filter((x): x is string => Boolean(x));
    const orgs = new Map((orgIds.length ? await tx.organization.findMany({ where: { id: { in: orgIds } }, select: { id: true, name: true } }) : []).map((o) => [o.id, o.name]));
    const where = { publisherId: { in: ids } };
    const [pubs, brands, lists, gurus, emails, promos] = await Promise.all([
      tx.ispyPublication.groupBy({ by: ["publisherId"], where: { ...where, deletedAt: null }, _count: { _all: true } }),
      tx.ispyBrand.groupBy({ by: ["publisherId"], where: { ...where, deletedAt: null }, _count: { _all: true } }),
      tx.ispyList.groupBy({ by: ["publisherId"], where: { ...where, deletedAt: null }, _count: { _all: true } }),
      tx.ispyGuru.groupBy({ by: ["publisherId"], where: { ...where, isIgnored: false }, _count: { _all: true } }),
      tx.ispyEmail.groupBy({ by: ["publisherId"], where, _count: { _all: true } }),
      // draft-promos: counts every promo the registry change touches, drafts included (they move too)
      tx.promo.groupBy({ by: ["publisherRefId"], where: { publisherRefId: { in: ids } }, _count: { _all: true } }),
    ]);
    const [p, b, l, g, e, pr] = [countMap(pubs, (r) => r.publisherId), countMap(brands, (r) => r.publisherId), countMap(lists, (r) => r.publisherId), countMap(gurus, (r) => r.publisherId), countMap(emails, (r) => r.publisherId), countMap(promos, (r) => r.publisherRefId)];
    return rows.map((r) => {
      const org = r.linkedOrganizationId ? orgs.get(r.linkedOrganizationId) ?? "an organization" : null;
      return {
        id: r.id, name: r.name, aliases: r.aliases, type: r.type, feed: r.feed, groupId: r.parentId,
        parentId: null, parentName: null, linkId: r.linkedOrganizationId, linkName: org,
        linked: Boolean(r.linkedOrganizationId),
        weight: (pr.get(r.id) ?? 0) + (e.get(r.id) ?? 0),
        facts: [r.type === "GROUP" ? "Group" : null, r.parent ? `in ${r.parent.name}` : null, org ? `Linked to ${org}` : null].filter((x): x is string => Boolean(x)),
        counts: [
          { label: "brand", n: b.get(r.id) ?? 0 },
          { label: "publication", n: p.get(r.id) ?? 0 },
          { label: "list", n: l.get(r.id) ?? 0 },
          { label: "guru", n: g.get(r.id) ?? 0 },
          { label: "email", n: e.get(r.id) ?? 0 },
          { label: "promo", n: pr.get(r.id) ?? 0 },
        ],
      };
    });
  }
  if (kind === "brand") {
    const rows = await tx.ispyBrand.findMany({ where: { id: { in: ids }, deletedAt: null }, select: { id: true, name: true, aliases: true, publisherId: true, linkedBrandId: true, publisher: { select: { name: true } } } });
    const brandIds = rows.map((r) => r.linkedBrandId).filter((x): x is string => Boolean(x));
    const brands = new Map((brandIds.length ? await tx.brand.findMany({ where: { id: { in: brandIds } }, select: { id: true, name: true } }) : []).map((o) => [o.id, o.name]));
    const pubs = await tx.ispyPublication.findMany({ where: { brandId: { in: ids }, deletedAt: null }, select: { id: true, brandId: true } });
    const pubIds = pubs.map((x) => x.id);
    const [lists, emails, promos] = pubIds.length
      ? await Promise.all([
          tx.ispyList.groupBy({ by: ["publicationId"], where: { publicationId: { in: pubIds }, deletedAt: null }, _count: { _all: true } }),
          tx.ispyEmail.groupBy({ by: ["publicationId"], where: { publicationId: { in: pubIds } }, _count: { _all: true } }),
          // draft-promos: counts every promo the registry change touches, drafts included (they move too)
          tx.promo.groupBy({ by: ["publicationRefId"], where: { publicationRefId: { in: pubIds } }, _count: { _all: true } }),
        ])
      : [[], [], []];
    const [l, e, pr] = [countMap(lists, (r) => r.publicationId), countMap(emails, (r) => r.publicationId), countMap(promos, (r) => r.publicationRefId)];
    const sum = (brandId: string, m: Map<string, number>) => pubs.filter((x) => x.brandId === brandId).reduce((a, x) => a + (m.get(x.id) ?? 0), 0);
    return rows.map((r) => {
      const linkName = r.linkedBrandId ? brands.get(r.linkedBrandId) ?? "a PubCommand brand" : null;
      const promosN = sum(r.id, pr);
      const emailsN = sum(r.id, e);
      return {
        id: r.id, name: r.name, aliases: r.aliases, parentId: r.publisherId, parentName: r.publisher.name, linkId: r.linkedBrandId, linkName,
        linked: Boolean(r.linkedBrandId), weight: promosN + emailsN,
        facts: [`under ${r.publisher.name}`, linkName ? `PubCommand brand ${linkName}` : null].filter((x): x is string => Boolean(x)),
        counts: [
          { label: "publication", n: pubs.filter((x) => x.brandId === r.id).length },
          { label: "list", n: sum(r.id, l) },
          { label: "email", n: emailsN },
          { label: "promo", n: promosN },
        ],
      };
    });
  }
  if (kind === "publication") {
    const rows = await tx.ispyPublication.findMany({
      where: { id: { in: ids }, deletedAt: null },
      select: { id: true, name: true, aliases: true, code: true, publisherId: true, linkedCalendarPublicationId: true, linkedOrganizationId: true, linkedBrandId: true, publisher: { select: { name: true, feed: true } }, brand: { select: { name: true } } },
    });
    const orgIds = distinct(rows.map((r) => r.linkedOrganizationId));
    const pcBrandIds = distinct(rows.map((r) => r.linkedBrandId));
    const orgs = new Map((orgIds.length ? await tx.organization.findMany({ where: { id: { in: orgIds } }, select: { id: true, name: true } }) : []).map((o) => [o.id, o.name]));
    const pcBrands = new Map((pcBrandIds.length ? await tx.brand.findMany({ where: { id: { in: pcBrandIds } }, select: { id: true, name: true } }) : []).map((o) => [o.id, o.name]));
    const recIds = rows.map((r) => r.linkedCalendarPublicationId).filter((x): x is string => Boolean(x));
    const recs = new Map((recIds.length ? await tx.calendarPublication.findMany({ where: { id: { in: recIds } }, select: { id: true, name: true, code: true } }) : []).map((r) => [r.id, `${r.name}${r.code ? ` (${r.code})` : ""}`]));
    const where = { publicationId: { in: ids } };
    const [lists, gurus, emails, promos, inboxes] = await Promise.all([
      tx.ispyList.groupBy({ by: ["publicationId"], where: { ...where, deletedAt: null }, _count: { _all: true } }),
      tx.ispyGuruPublication.groupBy({ by: ["publicationId"], where, _count: { _all: true } }),
      tx.ispyEmail.groupBy({ by: ["publicationId"], where, _count: { _all: true } }),
      // draft-promos: counts every promo the registry change touches, drafts included (they move too)
      tx.promo.groupBy({ by: ["publicationRefId"], where: { publicationRefId: { in: ids } }, _count: { _all: true } }),
      tx.ispyInbox.groupBy({ by: ["publicationId"], where: { ...where, status: { not: "RETIRED" } }, _count: { _all: true } }),
    ]);
    const [l, g, e, pr, ib] = [countMap(lists, (r) => r.publicationId), countMap(gurus, (r) => r.publicationId), countMap(emails, (r) => r.publicationId), countMap(promos, (r) => r.publicationRefId), countMap(inboxes, (r) => r.publicationId)];
    return rows.map((r) => {
      const linkName = r.linkedCalendarPublicationId ? recs.get(r.linkedCalendarPublicationId) ?? "a Publication Setup record" : null;
      return {
        id: r.id, name: r.name, aliases: r.aliases, code: r.code, parentId: r.publisherId, parentName: r.publisher.name, feed: r.publisher.feed,
        orgId: r.linkedOrganizationId, orgName: r.linkedOrganizationId ? orgs.get(r.linkedOrganizationId) ?? "an organization" : null,
        pcBrandId: r.linkedBrandId, pcBrandName: r.linkedBrandId ? pcBrands.get(r.linkedBrandId) ?? "a PubCommand brand" : null,
        linkId: r.linkedCalendarPublicationId, linkName,
        linked: Boolean(r.linkedCalendarPublicationId || r.linkedOrganizationId),
        weight: (pr.get(r.id) ?? 0) + (e.get(r.id) ?? 0),
        facts: [`under ${r.publisher.name}`, r.brand ? `brand ${r.brand.name}` : null, r.code ? `code ${r.code}` : "no pub code", linkName ? `Publication Setup: ${linkName}` : null].filter((x): x is string => Boolean(x)),
        counts: [
          { label: "list", n: l.get(r.id) ?? 0 },
          { label: "guru", n: g.get(r.id) ?? 0 },
          { label: "inbox", n: ib.get(r.id) ?? 0, plural: "inboxes" },
          { label: "email", n: e.get(r.id) ?? 0 },
          { label: "promo", n: pr.get(r.id) ?? 0 },
        ],
      };
    });
  }
  if (kind === "guru") {
    const rows = await tx.ispyGuru.findMany({ where: { id: { in: ids }, isIgnored: false }, select: { id: true, name: true, aliases: true, feed: true, publisherId: true, publisher: { select: { name: true } } } });
    const where = { guruId: { in: ids } };
    const [pubs, editorOf, lists, promos, editors] = await Promise.all([
      tx.ispyGuruPublication.groupBy({ by: ["guruId"], where, _count: { _all: true } }),
      tx.ispyGuruPublication.groupBy({ by: ["guruId"], where: { ...where, role: "editor" }, _count: { _all: true } }),
      tx.ispyGuruList.groupBy({ by: ["guruId"], where, _count: { _all: true } }),
      tx.promoGuru.groupBy({ by: ["guruId"], where, _count: { _all: true } }),
      tx.pubEditor.groupBy({ by: ["ispyGuruId"], where: { ispyGuruId: { in: ids } }, _count: { _all: true } }),
    ]);
    const [p, ed, l, pr, se] = [countMap(pubs, (r) => r.guruId), countMap(editorOf, (r) => r.guruId), countMap(lists, (r) => r.guruId), countMap(promos, (r) => r.guruId), countMap(editors, (r) => r.ispyGuruId)];
    return rows.map((r) => ({
      id: r.id, name: r.name, aliases: r.aliases, feed: r.feed, publisherId: r.publisherId, publisherName: r.publisher?.name ?? null,
      parentId: null, parentName: null, linkId: null, linkName: null,
      linked: (se.get(r.id) ?? 0) > 0,
      weight: (pr.get(r.id) ?? 0) + (p.get(r.id) ?? 0) + (l.get(r.id) ?? 0),
      facts: [r.publisher ? `publisher ${r.publisher.name}` : "no publisher", (ed.get(r.id) ?? 0) ? `editor of ${ed.get(r.id)}` : null, (se.get(r.id) ?? 0) ? "a Publication Setup editor" : null].filter((x): x is string => Boolean(x)),
      counts: [
        { label: "publication", n: p.get(r.id) ?? 0 },
        { label: "list", n: l.get(r.id) ?? 0 },
        { label: "promo", n: pr.get(r.id) ?? 0 },
        { label: "Publication Setup editor", n: se.get(r.id) ?? 0 },
      ],
    }));
  }
  const rows = await tx.ispyList.findMany({
    where: { id: { in: ids }, deletedAt: null },
    select: { id: true, name: true, synonyms: true, publisherId: true, publicationId: true, linkedCalendarPublicationId: true, publisher: { select: { name: true, feed: true } }, publication: { select: { name: true } } },
  });
  const recIds = rows.map((r) => r.linkedCalendarPublicationId).filter((x): x is string => Boolean(x));
  const recs = new Map((recIds.length ? await tx.calendarPublication.findMany({ where: { id: { in: recIds } }, select: { id: true, name: true, code: true } }) : []).map((r) => [r.id, `${r.name}${r.code ? ` (${r.code})` : ""}`]));
  const where = { listId: { in: ids } };
  const [emails, inboxes, rules, sightings, gurus] = await Promise.all([
    tx.ispyEmail.groupBy({ by: ["listId"], where, _count: { _all: true } }),
    tx.ispyInbox.groupBy({ by: ["listId"], where, _count: { _all: true } }),
    tx.ispyRoutingRule.groupBy({ by: ["listId"], where, _count: { _all: true } }),
    tx.ispyPromoSighting.groupBy({ by: ["listId"], where, _count: { _all: true } }),
    tx.ispyGuruList.groupBy({ by: ["listId"], where, _count: { _all: true } }),
  ]);
  const [e, ib, ru, si, g] = [countMap(emails, (r) => r.listId), countMap(inboxes, (r) => r.listId), countMap(rules, (r) => r.listId), countMap(sightings, (r) => r.listId), countMap(gurus, (r) => r.listId)];
  return rows.map((r) => {
    const linkName = r.linkedCalendarPublicationId ? recs.get(r.linkedCalendarPublicationId) ?? "a Publication Setup record" : null;
    const parentName = r.publication ? `${r.publication.name} (${r.publisher.name})` : `${r.publisher.name}, no publication`;
    return {
      id: r.id, name: r.name, aliases: r.synonyms, parentId: r.publicationId, parentName, publisherId: r.publisherId, publisherName: r.publisher.name, feed: r.publisher.feed,
      linkId: r.linkedCalendarPublicationId, linkName,
      linked: Boolean(r.linkedCalendarPublicationId),
      weight: e.get(r.id) ?? 0,
      facts: [`in ${parentName}`, linkName ? `Publication Setup: ${linkName}` : null].filter((x): x is string => Boolean(x)),
      counts: [
        { label: "email", n: e.get(r.id) ?? 0 },
        { label: "inbox", n: ib.get(r.id) ?? 0, plural: "inboxes" },
        { label: "routing rule", n: ru.get(r.id) ?? 0 },
        { label: "promo sighting", n: si.get(r.id) ?? 0 },
        { label: "guru", n: g.get(r.id) ?? 0 },
      ],
    };
  });
}

/** The suggested keeper: linked first, then the most promos and emails, then the order picked. */
export function defaultKeeper<T extends { id: string; linked: boolean; weight: number }>(rows: readonly T[]): T | undefined {
  return [...rows].sort((a, b) => Number(b.linked) - Number(a.linked) || b.weight - a.weight)[0];
}

/**
 * Inside a merge's transaction, for merges that do not go through mergeOne (Manage's pairwise merges, the AI agent's
 * publisher merge): the same rules on the live rows. Returns why the merge is refused, or null. The tick (a
 * publication under another publisher) is not asked there: picking the pair is the choice.
 */
export async function mergeRefusal(tx: IspyTx, kind: MergeKind, fromId: string, intoId: string): Promise<string | null> {
  const live = await loadRows(tx, kind, [fromId, intoId]);
  const keeper = live.find((r) => r.id === intoId);
  const from = live.find((r) => r.id === fromId);
  if (!keeper || !from) return `One of those ${NOUN[kind][1]} no longer exists.`;
  return check(kind, keeper, [from]).refusal;
}

/** The rules for this keeper and these others (see the file comment). */
export function check(kind: MergeKind, keeper: MergeRow, others: MergeRow[]): { refusal: string | null; ack: string | null; notes: string[] } {
  const all = [keeper, ...others];
  const notes: string[] = [];
  const withLink = (id: string) => all.filter((r) => r.linkId === id).map((r) => r.name);
  // Never across feeds (FinPub and Health): a publication or list counts its publisher's feed.
  if (distinct(all.map((r) => r.feed)).length > 1) {
    return { refusal: `They are in different feeds (FinPub and Health). Only ${NOUN[kind][1]} of the same feed can be merged.`, ack: null, notes };
  }
  if (kind === "publisher") {
    const orgs = distinct(all.map((r) => r.linkId));
    if (orgs.length > 1) {
      return { refusal: `They are linked to different organizations (${orgs.map((o) => `${withLink(o).join(", ")}: ${all.find((r) => r.linkId === o)!.linkName}`).join("; ")}). Publishers of different organizations can't be merged.`, ack: null, notes };
    }
    // A keeper linked to the same organization is fine (old data can have two); otherwise the linked one is kept.
    const linkedOther = others.find((r) => r.linkId && r.linkId !== keeper.linkId);
    if (linkedOther) return { refusal: `Keep ${linkedOther.name}: it is linked to the organization ${linkedOther.linkName}.`, ack: null, notes };
    if (new Set(all.map((r) => r.type === "GROUP")).size > 1) return { refusal: "A publishing group and a publisher can't be merged. Merge groups with groups and publishers with publishers.", ack: null, notes };
    const group = others.find((r) => r.id === keeper.groupId);
    if (group) return { refusal: `${keeper.name} is in the group ${group.name}, which would be merged away. Keep ${group.name}, or move ${keeper.name} out of the group first.`, ack: null, notes };
    return { refusal: null, ack: null, notes };
  }
  if (kind === "brand") {
    const parents = distinct(all.map((r) => r.parentId));
    if (parents.length > 1) return { refusal: `Only brands of the same publisher can be merged (${all.map((r) => `${r.name}: ${r.parentName}`).join("; ")}). Move the publications to one brand first.`, ack: null, notes };
    const links = distinct(all.map((r) => r.linkId));
    if (links.length > 1) return { refusal: `They are linked to different PubCommand brands (${all.filter((r) => r.linkId).map((r) => `${r.name}: ${r.linkName}`).join("; ")}). Two real brands can't be merged.`, ack: null, notes };
    if (!keeper.linkId && links.length) notes.push(`${keeper.name} takes the link to the PubCommand brand ${all.find((r) => r.linkId)!.linkName}.`);
    return { refusal: null, ack: null, notes };
  }
  if (kind === "publication" || kind === "list") {
    const links = distinct(all.map((r) => r.linkId));
    if (links.length > 1) {
      return { refusal: `They are linked to different Publication Setup records (${all.filter((r) => r.linkId).map((r) => `${r.name}: ${r.linkName}`).join("; ")}). Two real ${NOUN[kind][1]} can't be merged.`, ack: null, notes };
    }
    if (kind === "publication") {
      if (distinct(all.map((r) => r.orgId)).length > 1) {
        return { refusal: `They are linked to different organizations (${all.filter((r) => r.orgId).map((r) => `${r.name}: ${r.orgName}`).join("; ")}). Publications of different organizations can't be merged.`, ack: null, notes };
      }
      if (distinct(all.map((r) => r.pcBrandId)).length > 1) {
        return { refusal: `They are linked to different PubCommand brands (${all.filter((r) => r.pcBrandId).map((r) => `${r.name}: ${r.pcBrandName}`).join("; ")}). Two real publications can't be merged.`, ack: null, notes };
      }
    }
    if (!keeper.linkId && links.length) notes.push(`${keeper.name} takes the Publication Setup link (${all.find((r) => r.linkId)!.linkName}).`);
    const away = others.filter((r) => r.parentId !== keeper.parentId);
    let ack: string | null = null;
    if (kind === "publication") {
      if (away.length) ack = `${away.map((r) => r.name).join(", ")} ${away.length === 1 ? "is" : "are"} under another publisher (${distinct(away.map((r) => r.parentName)).join(", ")}). I understand this also moves ${away.length === 1 ? "its" : "their"} lists, mail and promos to ${keeper.parentName}.`;
      const codes = others.filter((r) => r.code && r.code !== keeper.code);
      if (!keeper.code && codes.length) {
        const [first, ...rest] = codes;
        notes.push(`${keeper.name} has no pub code: it takes ${first!.code} from ${first!.name}.`);
        if (rest.length) notes.push(`Pub codes not kept: ${rest.map((r) => `${r.code} (${r.name})`).join(", ")}. A publication has one pub code, and other names can't hold codes.`);
      } else if (codes.length) {
        notes.push(`${keeper.name} keeps its pub code ${keeper.code}. Not kept: ${codes.map((r) => `${r.code} (${r.name})`).join(", ")}. A publication has one pub code, and other names can't hold codes.`);
      }
    } else if (away.length) {
      ack = `${away.map((r) => r.name).join(", ")} ${away.length === 1 ? "is" : "are"} in another publication (${distinct(away.map((r) => r.parentName)).join(", ")}). I understand ${away.length === 1 ? "its" : "their"} mail, inboxes and rules move to ${keeper.parentName}.`;
    }
    return { refusal: null, ack, notes };
  }
  // guru
  const otherPublishers = others.filter((r) => r.publisherId && r.publisherId !== keeper.publisherId);
  if (!keeper.publisherId && otherPublishers.length) notes.push(`${keeper.name} has no publisher: it takes ${otherPublishers[0]!.publisherName} from ${otherPublishers[0]!.name}.`);
  else if (otherPublishers.length) notes.push(`${keeper.name} keeps its publisher ${keeper.publisherName} (a guru has one publisher). Their links to other publishers' publications move across as they are.`);
  return { refusal: null, ack: null, notes };
}

/** Labels in the preview: "3 publications". */
export function describeCounts(counts: readonly MergeCount[]): string {
  return counts.filter((c) => c.n > 0).map((c) => plural(c.n, c.label, c.plural)).join(", ");
}

function sumMoves(others: MergeRow[]): MergeCount[] {
  const out: MergeCount[] = [];
  for (const r of others) {
    for (const c of r.counts) {
      const hit = out.find((x) => x.label === c.label);
      if (hit) hit.n += c.n;
      else out.push({ ...c });
    }
  }
  return out;
}

const unique = (ids: readonly string[]) => [...new Set(ids)].slice(0, MAX_MERGE);

/** What merging these records into the keeper (or the suggested one) would do: read only. */
export async function planMerge(kind: MergeKind, ids: readonly string[], keeperId?: string | null): Promise<MergePlan> {
  const wanted = unique(ids);
  const rows = (await ispyDb((tx) => loadRows(tx, kind, wanted))).sort((a, b) => wanted.indexOf(a.id) - wanted.indexOf(b.id));
  const records: MergeRecord[] = rows.map((r) => ({ id: r.id, name: r.name, facts: r.facts, counts: r.counts }));
  const suggested = defaultKeeper(rows);
  const base = { kind, records, defaultKeeperId: suggested?.id ?? "", moves: [], aliasesAdded: [], notes: [], ack: null };
  if (ids.length > MAX_MERGE) return { ...base, keeperId: suggested?.id ?? "", refusal: `Merge at most ${MAX_MERGE} ${NOUN[kind][1]} at a time.` };
  if (rows.length < 2) return { ...base, keeperId: suggested?.id ?? "", refusal: `Tick at least two ${NOUN[kind][1]} to merge${rows.length < wanted.length ? " (some of them were removed meanwhile)" : ""}.` };
  const keeper = rows.find((r) => r.id === keeperId) ?? suggested!;
  const others = rows.filter((r) => r.id !== keeper.id);
  const rules = check(kind, keeper, others);
  let names = { name: keeper.name, aliases: keeper.aliases };
  const aliasesAdded: string[] = [];
  for (const o of others) {
    const add = aliasesToAdd(names, o);
    aliasesAdded.push(...add);
    names = { name: names.name, aliases: [...names.aliases, ...add] };
  }
  return { ...base, keeperId: keeper.id, moves: sumMoves(others), aliasesAdded, notes: rules.notes, refusal: rules.refusal, ack: rules.ack };
}

export type MergeResult = {
  ok: boolean;
  kind: MergeKind;
  keeper: { id: string; name: string } | null;
  merged: { id: string; name: string }[];
  /** Where it stopped (nothing after it was merged). */
  stopped: { name: string; reason: string } | null;
  /** The plan's refusal or a missing tick: nothing was merged. */
  error?: string;
  notes: string[];
  batch: string;
};

/** One duplicate into the keeper, in its own transaction, after the rules pass again on the live rows. Returns what moved, or why not (exported for tests). */
export async function mergeOne(kind: MergeKind, fromId: string, intoId: string, actorId: string, acknowledged: boolean): Promise<Record<string, unknown> | string> {
  return ispyDb(
    async (tx) => {
      const live = await loadRows(tx, kind, [fromId, intoId]);
      const keeper = live.find((r) => r.id === intoId);
      const from = live.find((r) => r.id === fromId);
      if (!keeper) return "the one to keep was removed meanwhile";
      if (!from) return "it was removed meanwhile";
      // The rules again, on the live rows: a plan that went stale (a link or parent changed meanwhile) never merges.
      const rules = check(kind, keeper, [from]);
      if (rules.refusal) return rules.refusal;
      if (rules.ack && !acknowledged) return `it needs the tick first (${rules.ack})`;
      if (kind === "publisher") return mergePublisherInto(tx, fromId, intoId);
      if (kind === "brand") return mergeBrandInto(tx, fromId, intoId);
      if (kind === "guru") return mergeGuruInto(tx, fromId, intoId);
      if (kind === "list") return mergeListInto(tx, fromId, intoId);
      // draft-promos: registry upkeep: a draft promo's links must follow the registry change too
      const promos = (await tx.promo.findMany({ where: { publicationRefId: fromId }, select: { id: true } })).map((p) => p.id);
      const moved = await mergePublicationInto(tx, fromId, intoId);
      // Their promos now take the keeper's funnel.
      if (promos.length) await refreshPromoTypes(tx, promos, actorId);
      return { ...moved, promos: promos.length };
    },
    { timeout: 120_000 },
  );
}

/** A keeper publication with no pub code takes the first merged one's, when no live publication of its publisher has it. */
async function fillPublicationCode(keeperId: string, codes: string[]): Promise<string | null> {
  return ispyDb(async (tx) => {
    const keeper = await tx.ispyPublication.findUnique({ where: { id: keeperId }, select: { code: true, publisherId: true } });
    if (!keeper || keeper.code) return null;
    for (const code of codes) {
      const taken = await tx.ispyPublication.findFirst({ where: { publisherId: keeper.publisherId, code, deletedAt: null }, select: { name: true } });
      if (taken) continue;
      await tx.ispyPublication.update({ where: { id: keeperId }, data: { code } });
      return code;
    }
    return null;
  });
}

/**
 * Merge every selected record into the keeper (see the file comment). The rules are checked again here; a missing
 * tick or a refusal merges nothing. The others go one at a time, the smallest first, and the run stops at the first
 * one that fails.
 */
export async function mergeRecords(kind: MergeKind, ids: readonly string[], keeperId: string, actorId: string, options: { acknowledged?: boolean } = {}): Promise<MergeResult> {
  const batch = randomUUID();
  const plan = await planMerge(kind, ids, keeperId);
  const keeperRow = plan.records.find((r) => r.id === plan.keeperId) ?? null;
  const mergedNames: string[] = [];
  const result: MergeResult = { ok: false, kind, keeper: keeperRow ? { id: keeperRow.id, name: keeperRow.name } : null, merged: [], stopped: null, notes: [], batch };
  if (plan.keeperId !== keeperId) return { ...result, error: "Pick the one to keep among the ticked records." };
  if (plan.refusal) return { ...result, error: plan.refusal };
  if (plan.ack && !options.acknowledged) return { ...result, error: `Nothing merged: tick the box first. ${plan.ack}` };
  const keeper = keeperRow!;
  const weight = (r: MergeRecord) => r.counts.reduce((a, c) => a + c.n, 0);
  const others = plan.records.filter((r) => r.id !== keeper.id).sort((a, b) => weight(a) - weight(b));
  const codes: string[] = [];
  for (const other of others) {
    // The code of a publication about to go (checked before it goes, for the keeper that has none).
    const code = kind === "publication" ? (await ispyDb((tx) => tx.ispyPublication.findUnique({ where: { id: other.id }, select: { code: true } })))?.code ?? null : null;
    const done = await mergeOne(kind, other.id, keeper.id, actorId, Boolean(options.acknowledged)).catch((error: unknown) => {
      console.error("[publications] merge failed", kind, other.id, error);
      return "could not be merged (an error was logged)";
    });
    if (typeof done === "string") {
      result.stopped = { name: other.name, reason: done };
      break;
    }
    if (code) codes.push(code);
    result.merged.push({ id: other.id, name: other.name });
    mergedNames.push(other.name);
    await appendPlatformAudit({
      actorId,
      action: `ispy.${kind}.merged`,
      targetType: MERGE_TARGET[kind],
      targetId: other.id,
      metadata: { into: keeper.id, intoName: keeper.name, fromName: other.name, moved: done, batch, via: "merge_popup" } as unknown as Prisma.InputJsonValue,
      // The merge is done: an audit that fails is logged, never turned into an error page.
    }).catch((error: unknown) => console.error("[publications] merge audit failed", kind, other.id, error));
  }
  if (result.merged.length) {
    if (kind === "publication") {
      const took = await fillPublicationCode(keeper.id, codes);
      if (took) result.notes.push(`${keeper.name} took the pub code ${took}.`);
      // The keeper may now hold a Publication Setup link: fill what is missing on either side.
      const synced = await pushRegistryToSetup(keeper.id, actorId, "fill").catch(() => null);
      if (synced) {
        result.notes.push(...warningText(synced.warnings));
        if (synced.pair?.nameMismatch) result.notes.push(`Its name differs from the Publication Setup record ("${synced.pair.nameMismatch.calendarName}"); neither was renamed.`);
      }
    }
    if (kind === "publisher" || kind === "publication") await deleteDuplicateInboxes().catch(() => undefined);
    clearRegistryCache();
    // Unlinked promo fields that name a merged publisher or brand link to the keeper's publisher (never fails the merge).
    if (kind === "publisher" || kind === "brand") {
      // The merged records' names and aliases (they stay on the removed rows).
      const ids = result.merged.map((m) => m.id);
      const rows = await ispyDb((tx) =>
        kind === "publisher" ? tx.ispyPublisher.findMany({ where: { id: { in: ids } }, select: { aliases: true } }) : tx.ispyBrand.findMany({ where: { id: { in: ids } }, select: { aliases: true } }),
      ).catch(() => [] as { aliases: string[] }[]);
      recheckReviewsNamed([...mergedNames, ...rows.flatMap((r) => r.aliases)], actorId, "merge");
    }
    clearRecordDirectoryCache();
    for (const id of [keeper.id, ...result.merged.map((m) => m.id)].slice(0, NOTE_LIMIT)) scheduleRecordNotes(MERGE_TARGET[kind], id);
  }
  result.ok = !result.stopped;
  return result;
}

/** The notice after a merge, in plain words. */
export function mergeNotice(r: MergeResult): string {
  const [one, many] = NOUN[r.kind];
  const into = r.keeper?.name ?? `the ${one} you kept`;
  const parts = [
    r.merged.length ? `Merged ${r.merged.length} ${r.merged.length === 1 ? one : many} into ${into}: ${r.merged.map((m) => m.name).join(", ")}.` : `Nothing merged into ${into}.`,
    r.stopped ? `Stopped at ${r.stopped.name}: ${r.stopped.reason}. The rest were not merged.` : null,
    ...r.notes,
  ];
  return parts.filter(Boolean).join(" ");
}
