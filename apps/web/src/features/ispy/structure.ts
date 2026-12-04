import { appendPlatformAudit, organizationHasModule } from "@pubcommand/db";
import { canonListName, sameRegistryName } from "../../../../../modules/ispy/index";
import { ispyDb, type IspyTx } from "./db";
import { movePublicationTo, syncListsToAssignments } from "./merge";
import { reidentifyBrand } from "../publications/one-brand";
import { clearIssueListsNotOfTheirPublication } from "../calendar/issue-lists";

/**
 * How iSpy lines up with PubCommand (AGENTS.md, "Hierarchy and Alternative Terms"):
 *   Publishing group (Agora)
 *   → Publisher = a PubCommand organization (The Oxford Group, Banyan Hill)
 *     → Brand / franchise = one of its brands (Monument Traders Alliance, Grey Swan Fraternity)
 *       → Publication = a Publication Setup record, signified by its pub code (XAI)
 *         → Lists = that publication's editorial or dedicated lists
 * In iSpy tables: IspyPublisher ↔ organization, IspyBrand ↔ brand (iSpy's own for competitors),
 * IspyPublication ↔ Publication Setup record (brandId = its brand), IspyList ↔ a list of that
 * publication (kind EDITORIAL/DEDICATED).
 */

const feedForNiche = (niche: string | null | undefined) => ((niche ?? "").toLowerCase() === "health" ? "HEALTH" : "FINPUB");

/** When iSpy briefly filed Publication Setup records as lists of a brand (2026-11-29). */
const LIST_FILING_STARTED = new Date("2026-11-29T13:20:00Z");

async function mailCount(tx: IspyTx, publisherIds: string[]): Promise<Map<string, number>> {
  const rows = await tx.ispyEmail.groupBy({ by: ["publisherId"], where: { publisherId: { in: publisherIds } }, _count: { _all: true } });
  return new Map(rows.map((r) => [r.publisherId!, r._count._all]));
}

/** ispy_settings key set when staff unlink an organization from its publisher (console → Organizations → Publisher). */
export const orgUnlinkedKey = (organizationId: string) => `org-unlinked:${organizationId}`;

/** The organization's iSpy publisher: the linked one with the most mail, an unlinked one with its name, or a new one (neither once staff unlinked it). */
export async function ensurePublisherForOrg(tx: IspyTx, organizationId: string, options: { create?: boolean; feed?: string } = {}): Promise<string | null> {
  const org = await tx.organization.findUnique({ where: { id: organizationId }, select: { name: true, brands: { select: { name: true, niche: true } } } });
  if (!org) return null;
  const linked = await tx.ispyPublisher.findMany({ where: { deletedAt: null, linkedOrganizationId: organizationId, type: { notIn: ["AFFILIATE", "GROUP"] } }, select: { id: true, createdAt: true } });
  if (linked.length) {
    const mail = await mailCount(tx, linked.map((l) => l.id));
    return [...linked].sort((a, b) => (mail.get(b.id) ?? 0) - (mail.get(a.id) ?? 0) || a.createdAt.getTime() - b.createdAt.getTime())[0]!.id;
  }
  // Staff unlinked this organization from its publisher on purpose: no automatic re-link, no new publisher.
  if (await tx.ispySetting.findUnique({ where: { key: orgUnlinkedKey(organizationId) }, select: { key: true } })) return null;
  const unlinked = await tx.ispyPublisher.findMany({ where: { deletedAt: null, linkedOrganizationId: null, type: { notIn: ["AFFILIATE", "GROUP"] } }, select: { id: true, name: true, type: true } });
  const hit = unlinked.find((p) => sameRegistryName(p.name, org.name));
  if (hit) {
    await tx.ispyPublisher.update({ where: { id: hit.id }, data: { linkedOrganizationId: organizationId, ...(hit.type === "COMPETITOR" || hit.type === "UNKNOWN" ? { type: "INTERNAL" } : {}) } });
    return hit.id;
  }
  if (options.create === false) return null;
  const feed = options.feed ?? feedForNiche(org.brands.find((b) => b.niche)?.niche);
  return (await tx.ispyPublisher.create({ data: { name: org.name, type: "INTERNAL", feed, linkedOrganizationId: organizationId, isConfirmed: true }, select: { id: true } })).id;
}

/**
 * The iSpy brand for a PubCommand brand under a publisher: the one linked to it, else an
 * unlinked one of that publisher with its name (then linked), else a new one.
 */
async function ensureIspyBrandRow(tx: IspyTx, publisherId: string, pubcommandBrandId: string): Promise<string | null> {
  const brand = await tx.brand.findUnique({ where: { id: pubcommandBrandId }, select: { name: true } });
  if (!brand) return null;
  const mine = await tx.ispyBrand.findMany({ where: { publisherId, deletedAt: null }, select: { id: true, name: true, aliases: true, linkedBrandId: true } });
  const linked = mine.find((b) => b.linkedBrandId === pubcommandBrandId);
  if (linked) return linked.id;
  // A registry brand staff unlinked on purpose (ispy_settings brand-unlinked:<id>, features/publications/org-brand.ts)
  // is never re-linked by name.
  const remembered = new Set(
    (await tx.ispySetting.findMany({ where: { key: { in: mine.map((b) => `brand-unlinked:${b.id}`) } }, select: { key: true } })).map((s) => s.key.slice("brand-unlinked:".length)),
  );
  const named = mine.find((b) => !b.linkedBrandId && !remembered.has(b.id) && [b.name, ...b.aliases].some((n) => canonListName(n) === canonListName(brand.name)));
  if (named) {
    await tx.ispyBrand.update({ where: { id: named.id }, data: { linkedBrandId: pubcommandBrandId } });
    const org = await tx.brand.findUnique({ where: { id: pubcommandBrandId }, select: { organizationId: true } });
    await tx.ispyPublication.updateMany({ where: { brandId: named.id, deletedAt: null }, data: { linkedBrandId: pubcommandBrandId, linkedOrganizationId: org?.organizationId ?? null } });
    return named.id;
  }
  // Linked under another publisher (it moved organizations): bring it here.
  const elsewhere = await tx.ispyBrand.findFirst({ where: { linkedBrandId: pubcommandBrandId, deletedAt: null }, select: { id: true } });
  if (elsewhere) {
    await tx.ispyBrand.update({ where: { id: elsewhere.id }, data: { publisherId } });
    // A publication's brand is always one of its own publisher's: publications left under the old publisher lose it
    // (one with a Publication Setup record of this brand takes it again when it moves here with its record).
    const left = await tx.ispyPublication.findMany({ where: { brandId: elsewhere.id, publisherId: { not: publisherId } }, select: { id: true } });
    if (left.length) {
      await tx.ispyPublication.updateMany({ where: { id: { in: left.map((p) => p.id) } }, data: { brandId: null, linkedBrandId: null, linkedOrganizationId: null } });
      for (const p of left) await appendPlatformAudit({ actorId: null, action: "ispy.publication.brand_cleared", targetType: "ispy_publication", targetId: p.id, metadata: { ispyBrandId: elsewhere.id, reason: "brand_moved_publisher" } });
      for (const p of left) await markCopiesStale(tx, { publicationId: p.id });
    }
    return elsewhere.id;
  }
  // One brand record: the organization brand's id, unless a removed or unlinked registry brand still holds it
  // (reidentifyBrand moves a removed holder aside; brandDrift reports the rest).
  const free = !(await tx.ispyBrand.findUnique({ where: { id: pubcommandBrandId }, select: { id: true } }));
  return (await tx.ispyBrand.create({ data: { ...(free ? { id: pubcommandBrandId } : {}), publisherId, name: brand.name, linkedBrandId: pubcommandBrandId }, select: { id: true } })).id;
}

/**
 * The registry brand of an organization brand under `publisherId` (linked, linked by name, moved from another
 * publisher, or made), always with the organization brand's id: one brand record (features/publications/one-brand.ts).
 */
export async function ensureIspyBrand(tx: IspyTx, publisherId: string, pubcommandBrandId: string): Promise<string | null> {
  const id = await ensureIspyBrandRow(tx, publisherId, pubcommandBrandId);
  if (!id || id === pubcommandBrandId) return id;
  return (await reidentifyBrand(tx, id, pubcommandBrandId, null)) ? pubcommandBrandId : id;
}

export type RecordRow = { id: string; code: string; dedicatedCode: string | null; name: string; brandId: string };

/**
 * The iSpy publication of a Publication Setup record, under its organization's publisher and
 * carrying the record's brand. Prefers what iSpy has: the publication linked to the record;
 * else one of that publisher with no record whose lists carry the record's code, or with the
 * record's name; else a new one. Returns its id and whether it was made now.
 */
export async function ensurePublicationForRecord(tx: IspyTx, record: RecordRow, options: { create?: boolean } = {}): Promise<{ publicationId: string; created: boolean } | null> {
  const brand = await tx.brand.findUnique({ where: { id: record.brandId }, select: { niche: true, organizationId: true } });
  if (!brand) return null;
  const publisherId = await ensurePublisherForOrg(tx, brand.organizationId, { create: options.create, feed: feedForNiche(brand.niche) });
  if (!publisherId) return null;
  const brandRowId = await ensureIspyBrand(tx, publisherId, record.brandId);
  const link = { linkedBrandId: record.brandId, linkedOrganizationId: brand.organizationId, brandId: brandRowId };
  const linked = await tx.ispyPublication.findFirst({ where: { linkedCalendarPublicationId: record.id, deletedAt: null }, select: { id: true, publisherId: true } });
  if (linked) {
    if (linked.publisherId !== publisherId) await movePublicationTo(tx, linked.id, publisherId);
    const before = await tx.ispyPublication.findUnique({ where: { id: linked.id }, select: { brandId: true, linkedBrandId: true } });
    await tx.ispyPublication.update({ where: { id: linked.id }, data: link });
    if (before?.brandId !== link.brandId || before?.linkedBrandId !== link.linkedBrandId) await markCopiesStale(tx, { publicationId: linked.id });
    return { publicationId: linked.id, created: false };
  }
  const codes = [record.code, record.dedicatedCode ?? ""].map((c) => c.toUpperCase()).filter(Boolean);
  const candidates = await tx.ispyPublication.findMany({
    where: { deletedAt: null, publisherId, linkedCalendarPublicationId: null },
    select: { id: true, name: true, aliases: true, lists: { where: { deletedAt: null }, select: { editorialPubCode: true, dedicatedPubCode: true } } },
  });
  const hit =
    candidates.find((p) => p.lists.some((l) => [l.editorialPubCode, l.dedicatedPubCode].some((c) => !!c && codes.includes(c.toUpperCase())))) ??
    candidates.find((p) => [p.name, ...p.aliases].some((n) => canonListName(n) === canonListName(record.name)));
  if (hit) {
    await tx.ispyPublication.update({ where: { id: hit.id }, data: { ...link, linkedCalendarPublicationId: record.id } });
    await markCopiesStale(tx, { publicationId: hit.id });
    return { publicationId: hit.id, created: false };
  }
  if (options.create === false) return null;
  const made = await tx.ispyPublication.create({ data: { publisherId, name: record.name.slice(0, 200), ...link, linkedCalendarPublicationId: record.id }, select: { id: true } });
  return { publicationId: made.id, created: true };
}

/** Move a list (and its mail, inboxes, rules) under a publication, taking that publication's record and codes. */
export async function placeListUnder(tx: IspyTx, listId: string, publicationId: string): Promise<void> {
  const pub = await tx.ispyPublication.findUnique({ where: { id: publicationId }, select: { publisherId: true, linkedCalendarPublicationId: true } });
  const list = await tx.ispyList.findUnique({ where: { id: listId }, select: { kind: true } });
  if (!pub || !list) return;
  const record = pub.linkedCalendarPublicationId ? await tx.calendarPublication.findUnique({ where: { id: pub.linkedCalendarPublicationId }, select: { code: true, dedicatedCode: true } }) : null;
  const target = { publicationId, publisherId: pub.publisherId };
  await tx.ispyList.update({
    where: { id: listId },
    data: { ...target, linkedCalendarPublicationId: pub.linkedCalendarPublicationId, ...(record ? (list.kind === "DEDICATED" ? { dedicatedPubCode: record.dedicatedCode ?? record.code } : { editorialPubCode: record.code }) : {}) },
  });
  await tx.ispyEmail.updateMany({ where: { listId }, data: target });
  await tx.ispyInbox.updateMany({ where: { listId }, data: target });
  await tx.ispyRoutingRule.updateMany({ where: { listId }, data: target });
  await markCopiesStale(tx, { listId });
}

/** Copies whose mail matches this are re-filed in the Brain on the next catch-up (their brand or folder may have changed). */
export async function markCopiesStale(tx: IspyTx, where: { listId?: string; publicationId?: string; publisherId?: string }): Promise<void> {
  const copies = await tx.ispyEmail.findMany({ where: { ...where, copyId: { not: null } }, select: { copyId: true }, distinct: ["copyId"] });
  if (copies.length) await tx.ispyCopy.updateMany({ where: { id: { in: copies.map((c) => c.copyId!) } }, data: { brainSyncedAt: null } });
}

/**
 * Undo the brief "record = list" filing (2026-11-29): every Publication Setup record whose
 * lists sit under another publication gets its own publication back — the one that was folded
 * away (restored, matched by name) or a new one — and its lists, mail and inboxes move back.
 * The list made then to hold a publication's own mail is dissolved back into the publication,
 * and brand-named publications made then and now empty are removed. Idempotent.
 */
export async function restoreRecordPublications(): Promise<{ restored: number }> {
  const recordIds = await ispyDb(async (tx) => {
    const lists = await tx.ispyList.findMany({ where: { deletedAt: null, linkedCalendarPublicationId: { not: null } }, select: { linkedCalendarPublicationId: true, publication: { select: { linkedCalendarPublicationId: true } } } });
    return [...new Set(lists.filter((l) => l.publication?.linkedCalendarPublicationId !== l.linkedCalendarPublicationId).map((l) => l.linkedCalendarPublicationId!))];
  });
  let restored = 0;
  for (const recordId of recordIds) {
    const done = await ispyDb(async (tx) => {
      const record = await tx.calendarPublication.findUnique({ where: { id: recordId }, select: { id: true, code: true, dedicatedCode: true, name: true, brandId: true, organizationId: true, deletedAt: true } });
      if (!record || record.deletedAt) return false;
      const lists = await tx.ispyList.findMany({ where: { deletedAt: null, linkedCalendarPublicationId: record.id }, select: { id: true, name: true, createdAt: true, publisherId: true, publication: { select: { linkedCalendarPublicationId: true } } } });
      const misplaced = lists.filter((l) => l.publication?.linkedCalendarPublicationId !== record.id);
      if (!misplaced.length) return false;
      let publicationId = (await tx.ispyPublication.findFirst({ where: { linkedCalendarPublicationId: record.id, deletedAt: null }, select: { id: true } }))?.id ?? null;
      if (!publicationId) {
        // The publication folded away then: deleted since, same publisher, its name is the record's or one of these lists'.
        const names = new Set([record.name, ...lists.map((l) => l.name)].map(canonListName));
        const folded = (await tx.ispyPublication.findMany({ where: { deletedAt: { gte: LIST_FILING_STARTED }, publisherId: { in: [...new Set(lists.map((l) => l.publisherId))] } }, select: { id: true, name: true, aliases: true }, orderBy: { deletedAt: "desc" } })).find((p) => [p.name, ...p.aliases].some((n) => names.has(canonListName(n))));
        if (folded) {
          await tx.ispyPublication.updateMany({ where: { linkedCalendarPublicationId: record.id }, data: { linkedCalendarPublicationId: null } });
          await tx.ispyPublication.update({ where: { id: folded.id }, data: { deletedAt: null, linkedCalendarPublicationId: record.id } });
          publicationId = folded.id;
        } else {
          publicationId = (await ensurePublicationForRecord(tx, record))?.publicationId ?? null;
        }
      }
      if (!publicationId) return false;
      // Make sure it sits under its organization's publisher, with its brand.
      await ensurePublicationForRecord(tx, record);
      const pub = (await tx.ispyPublication.findUnique({ where: { id: publicationId }, select: { name: true } }))!;
      for (const l of misplaced) await placeListUnder(tx, l.id, publicationId);
      // The list that was made to hold the publication's own mail goes back into the publication.
      const own = lists.find((l) => l.createdAt >= LIST_FILING_STARTED && (canonListName(l.name) === canonListName(pub.name) || canonListName(l.name) === canonListName(record.name)));
      if (own) {
        await tx.ispyEmail.updateMany({ where: { listId: own.id }, data: { listId: null } });
        await tx.ispyInbox.updateMany({ where: { listId: own.id }, data: { listId: null, level: "PUBLICATION" } });
        await tx.ispyRoutingRule.updateMany({ where: { listId: own.id }, data: { listId: null } });
        await tx.ispyList.update({ where: { id: own.id }, data: { deletedAt: new Date() } });
      }
      // Calendar issues keep only a list of their publication: the record's issues and those naming a moved list.
      const issueLists = await tx.calendarIssue.findMany({ where: { organizationId: record.organizationId, brandId: record.brandId, publicationCode: record.code, listId: { not: null } }, select: { listId: true }, distinct: ["listId"] });
      await clearIssueListsNotOfTheirPublication(tx, [...lists.map((l) => l.id), ...issueLists.map((i) => i.listId!)]);
      return true;
    }, { timeout: 120_000 });
    if (done) {
      restored += 1;
      await appendPlatformAudit({ actorId: null, action: "ispy.publication.restored", targetType: "ispy_publication", targetId: null, metadata: { calendarPublicationId: recordId, why: "record filed as a list on 2026-11-29" } });
    }
  }
  // Brand-named publications made then, now with no lists and no mail, go.
  await ispyDb(async (tx) => {
    const made = await tx.ispyPublication.findMany({ where: { deletedAt: null, createdAt: { gte: LIST_FILING_STARTED }, linkedCalendarPublicationId: null, linkedBrandId: { not: null } }, select: { id: true, name: true, linkedBrandId: true } });
    for (const p of made) {
      const brand = await tx.brand.findUnique({ where: { id: p.linkedBrandId! }, select: { name: true } });
      if (!brand || canonListName(brand.name) !== canonListName(p.name)) continue;
      // Big ideas, copy platforms and calendar events that name it keep it (a removed publication would leave them pointing at nothing).
      const [lists, emails, ideas, platforms, events] = await Promise.all([
        tx.ispyList.count({ where: { publicationId: p.id, deletedAt: null } }),
        tx.ispyEmail.count({ where: { publicationId: p.id } }),
        tx.copyIdea.count({ where: { publicationId: p.id } }),
        tx.copyPlatform.count({ where: { publicationId: p.id } }),
        tx.calendarEvent.count({ where: { publicationId: p.id } }),
      ]);
      if (!lists && !emails && !ideas && !platforms && !events) await tx.ispyPublication.update({ where: { id: p.id }, data: { deletedAt: new Date() } });
    }
  });
  return { restored };
}

/** Every Publication Setup record of the given organizations has its publication (no inboxes are made here). */
export async function syncRecordsToPublications(organizationIds?: string[]): Promise<{ publications: number }> {
  const records = await ispyDb((tx) =>
    tx.calendarPublication.findMany({ where: { deletedAt: null, status: { not: "retired" }, ...(organizationIds ? { organizationId: { in: organizationIds } } : {}) }, select: { id: true, code: true, dedicatedCode: true, name: true, brandId: true }, take: 2000 }),
  );
  // A record staff removed from iSpy (a removed publication still holds it) stays out.
  const removed = new Set((await ispyDb((tx) => tx.ispyPublication.findMany({ where: { deletedAt: { not: null }, linkedCalendarPublicationId: { not: null } }, select: { linkedCalendarPublicationId: true } }))).map((r) => r.linkedCalendarPublicationId!));
  let publications = 0;
  for (const r of records) {
    if (removed.has(r.id)) continue;
    const done = await ispyDb((tx) => ensurePublicationForRecord(tx, r), { timeout: 60_000 }).catch(() => null);
    if (done?.created) publications += 1;
  }
  return { publications };
}

/** Organizations iSpy tracks: those with the iSpy app, and every one with a finance or health brand. */
async function trackedOrganizations(): Promise<string[]> {
  const orgs = await ispyDb((tx) => tx.organization.findMany({ where: { deletedAt: null }, select: { id: true, brands: { select: { niche: true } } } }));
  const out: string[] = [];
  for (const o of orgs) {
    if (o.brands.some((b) => ["finance", "health"].includes((b.niche ?? "").toLowerCase())) || (await organizationHasModule(o.id, "intel"))) out.push(o.id);
  }
  return out;
}

/**
 * "Sync with PubCommand" (Admin → iSpy → Publications, and after the iSpy import): every tracked
 * organization gets its publisher, every Publication Setup record its publication (under the
 * organization, carrying its brand), and linked lists are set up in the brands' list assignments.
 * No inboxes are made.
 */
export async function syncWithPubCommand(actorId: string | null): Promise<{ restored: number; publications: number; assignments: number }> {
  const { restored } = await restoreRecordPublications();
  const orgIds = await trackedOrganizations();
  // Every brand of a tracked organization is a brand of its publisher, even before it has publications.
  for (const organizationId of orgIds) {
    await ispyDb(async (tx) => {
      const publisherId = await ensurePublisherForOrg(tx, organizationId);
      if (!publisherId) return;
      for (const b of await tx.brand.findMany({ where: { organizationId }, select: { id: true } })) await ensureIspyBrand(tx, publisherId, b.id);
    }, { timeout: 60_000 }).catch(() => undefined);
  }
  const { publications } = await syncRecordsToPublications(orgIds);
  const assignments = await syncListsToAssignments().catch(() => 0);
  await appendPlatformAudit({ actorId, action: "ispy.registry.synced", targetType: "ispy_publisher", targetId: null, metadata: { restored, publications, assignments } });
  return { restored, publications, assignments };
}
