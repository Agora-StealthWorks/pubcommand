import { appendPlatformAudit, organizationHasModule } from "@pubcommand/db";
import { canonListName, sameRegistryName } from "../../../../../modules/ispy/index";
import { ispyDb, type IspyTx } from "./db";
import { mergePublicationInto, movePublicationTo, syncListsToAssignments } from "./merge";

/**
 * How iSpy lines up with PubCommand:
 *   Group (Agora)  →  Publisher = a PubCommand organization (Banyan Hill)
 *                  →  Publication = one of its brands (Grey Swan Fraternity)
 *                  →  Lists = that brand's Publication Setup records, editorial or dedicated
 *                     (Grey Swan Daily). One record can have several lists (Free, Hotlist).
 * These helpers find or make each level, preferring what iSpy already has (with its mail).
 */

const feedForNiche = (niche: string | null | undefined) => ((niche ?? "").toLowerCase() === "health" ? "HEALTH" : "FINPUB");

async function mailCount(tx: IspyTx, where: { publisherId?: { in: string[] }; publicationId?: { in: string[] } }): Promise<Map<string, number>> {
  const key = where.publisherId ? "publisherId" : "publicationId";
  const rows = await tx.ispyEmail.groupBy({ by: [key], where, _count: { _all: true } });
  return new Map(rows.map((r) => [(r as Record<string, unknown>)[key] as string, r._count._all]));
}

/** The organization's iSpy publisher: the linked one with the most mail, an unlinked one with its name, or a new one. */
export async function ensurePublisherForOrg(tx: IspyTx, organizationId: string, options: { create?: boolean; feed?: string } = {}): Promise<string | null> {
  const org = await tx.organization.findUnique({ where: { id: organizationId }, select: { name: true, brands: { select: { name: true, niche: true } } } });
  if (!org) return null;
  const linked = await tx.ispyPublisher.findMany({ where: { deletedAt: null, linkedOrganizationId: organizationId, type: { notIn: ["AFFILIATE", "GROUP"] } }, select: { id: true, createdAt: true } });
  if (linked.length) {
    const mail = await mailCount(tx, { publisherId: { in: linked.map((l) => l.id) } });
    return [...linked].sort((a, b) => (mail.get(b.id) ?? 0) - (mail.get(a.id) ?? 0) || a.createdAt.getTime() - b.createdAt.getTime())[0]!.id;
  }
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
 * The brand's iSpy publication, under its organization's publisher. Old-style publications
 * that stand for a Publication Setup record (linkedCalendarPublicationId) are not brands and
 * are never picked here.
 */
export async function ensurePublicationForBrand(tx: IspyTx, brandId: string, options: { create?: boolean } = {}): Promise<string | null> {
  const brand = await tx.brand.findUnique({ where: { id: brandId }, select: { id: true, name: true, niche: true, organizationId: true } });
  if (!brand) return null;
  const publisherId = await ensurePublisherForOrg(tx, brand.organizationId, { create: options.create, feed: feedForNiche(brand.niche) });
  if (!publisherId) return null;
  const linked = await tx.ispyPublication.findMany({ where: { deletedAt: null, linkedBrandId: brandId, linkedCalendarPublicationId: null }, select: { id: true, publisherId: true, createdAt: true } });
  let id: string | null = null;
  if (linked.length) {
    const mail = await mailCount(tx, { publicationId: { in: linked.map((l) => l.id) } });
    const sorted = [...linked].sort((a, b) => Number(b.publisherId === publisherId) - Number(a.publisherId === publisherId) || (mail.get(b.id) ?? 0) - (mail.get(a.id) ?? 0) || a.createdAt.getTime() - b.createdAt.getTime());
    id = sorted[0]!.id;
    // Several publications for one brand are one publication.
    for (const extra of sorted.slice(1)) await mergePublicationInto(tx, extra.id, id);
  } else {
    // An unlinked publication with the brand's name under the organization's publisher.
    const named = (await tx.ispyPublication.findMany({ where: { deletedAt: null, publisherId, linkedBrandId: null, linkedCalendarPublicationId: null }, select: { id: true, name: true } })).find((p) => canonListName(p.name) === canonListName(brand.name));
    if (named) id = named.id;
    else if (options.create === false) return null;
    else id = (await tx.ispyPublication.create({ data: { publisherId, name: brand.name, linkedBrandId: brandId, linkedOrganizationId: brand.organizationId }, select: { id: true } })).id;
  }
  const pub = await tx.ispyPublication.findUnique({ where: { id }, select: { publisherId: true } });
  if (pub && pub.publisherId !== publisherId) await movePublicationTo(tx, id, publisherId);
  await tx.ispyPublication.update({ where: { id }, data: { linkedBrandId: brandId, linkedOrganizationId: brand.organizationId } });
  return id;
}

type RecordRow = { id: string; code: string; dedicatedCode: string | null; name: string; brandId: string };

/** Move a list (and its mail, inboxes, rules) under a publication. */
async function placeList(tx: IspyTx, listId: string, publicationId: string) {
  const pub = await tx.ispyPublication.findUnique({ where: { id: publicationId }, select: { publisherId: true } });
  if (!pub) return;
  const target = { publicationId, publisherId: pub.publisherId };
  await tx.ispyList.update({ where: { id: listId }, data: target });
  await tx.ispyEmail.updateMany({ where: { listId }, data: target });
  await tx.ispyInbox.updateMany({ where: { listId }, data: target });
  await tx.ispyRoutingRule.updateMany({ where: { listId }, data: target });
}

/** The codes a list carries for its record: editorial lists the record's code, dedicated ones its dedicated code. */
function codesFor(kind: string, record: RecordRow) {
  return kind === "DEDICATED" ? { dedicatedPubCode: record.dedicatedCode ?? record.code } : { editorialPubCode: record.code };
}

/**
 * The list(s) of a Publication Setup record, under its brand's publication. Lists already
 * linked to the record are moved there if needed; else a list of the brand or organization
 * with the record's name or code is linked; else one is made. Returns the record's first list.
 */
export async function ensureListForRecord(tx: IspyTx, record: RecordRow, options: { create?: boolean } = {}): Promise<{ listId: string; created: boolean } | null> {
  const publicationId = await ensurePublicationForBrand(tx, record.brandId, { create: options.create });
  if (!publicationId) return null;
  const linked = await tx.ispyList.findMany({ where: { deletedAt: null, linkedCalendarPublicationId: record.id }, select: { id: true, publicationId: true }, orderBy: { createdAt: "asc" } });
  if (linked.length) {
    for (const l of linked) if (l.publicationId !== publicationId) await placeList(tx, l.id, publicationId);
    return { listId: linked[0]!.id, created: false };
  }
  const pub = (await tx.ispyPublication.findUnique({ where: { id: publicationId }, select: { publisherId: true } }))!;
  const codes = [record.code, record.dedicatedCode ?? ""].map((c) => c.toUpperCase()).filter(Boolean);
  const candidates = await tx.ispyList.findMany({ where: { deletedAt: null, linkedCalendarPublicationId: null, publisherId: pub.publisherId }, select: { id: true, name: true, synonyms: true, kind: true, editorialPubCode: true, dedicatedPubCode: true, publicationId: true } });
  const hit =
    candidates.find((l) => [l.editorialPubCode, l.dedicatedPubCode].some((c) => !!c && codes.includes(c.toUpperCase()))) ??
    candidates.find((l) => [l.name, ...l.synonyms].some((n) => canonListName(n) === canonListName(record.name)));
  if (hit) {
    if (hit.publicationId !== publicationId) await placeList(tx, hit.id, publicationId);
    await tx.ispyList.update({ where: { id: hit.id }, data: { linkedCalendarPublicationId: record.id, ...codesFor(hit.kind, record) } });
    return { listId: hit.id, created: false };
  }
  if (options.create === false) return null;
  const list = await tx.ispyList.create({ data: { ...{ publicationId, publisherId: pub.publisherId }, name: record.name.slice(0, 200), category: "FREE_EDITORIAL", kind: "EDITORIAL", linkedCalendarPublicationId: record.id, editorialPubCode: record.code }, select: { id: true } });
  return { listId: list.id, created: true };
}

/**
 * One-time move to the structure above: every old-style iSpy publication that stood for a
 * Publication Setup record becomes list(s) of its brand's publication. Its lists move across
 * and link to the record; its own mail and publication inbox go to a list with its name (made
 * if it has none). Nothing with mail is lost. Idempotent: it finds nothing once done.
 */
export async function restructureToBrands(): Promise<{ converted: number }> {
  const olds = await ispyDb((tx) => tx.ispyPublication.findMany({ where: { deletedAt: null, linkedCalendarPublicationId: { not: null } }, select: { id: true }, take: 200 }));
  let converted = 0;
  for (const { id } of olds) {
    const ok = await ispyDb(async (tx) => {
      const p = await tx.ispyPublication.findUnique({ where: { id }, select: { id: true, name: true, deletedAt: true, linkedCalendarPublicationId: true, lists: { where: { deletedAt: null }, select: { id: true, name: true, kind: true, linkedCalendarPublicationId: true } } } });
      if (!p || p.deletedAt || !p.linkedCalendarPublicationId) return false;
      const record = await tx.calendarPublication.findUnique({ where: { id: p.linkedCalendarPublicationId }, select: { id: true, code: true, dedicatedCode: true, name: true, brandId: true, deletedAt: true } });
      // A record that is gone: the publication stays as it is, unlinked.
      if (!record || record.deletedAt) {
        await tx.ispyPublication.update({ where: { id }, data: { linkedCalendarPublicationId: null } });
        return false;
      }
      // Find (or make) the brand's publication while this one still holds the record, so it is
      // never picked as the brand's own; then release the record (unique on publications).
      const target = await ensurePublicationForBrand(tx, record.brandId);
      if (!target || target === id) return false;
      await tx.ispyPublication.update({ where: { id }, data: { linkedCalendarPublicationId: null } });
      const targetPub = (await tx.ispyPublication.findUnique({ where: { id: target }, select: { publisherId: true } }))!;
      for (const l of p.lists) {
        if (!l.linkedCalendarPublicationId) await tx.ispyList.update({ where: { id: l.id }, data: { linkedCalendarPublicationId: record.id, ...codesFor(l.kind, record) } });
      }
      const ownMail = await tx.ispyEmail.count({ where: { publicationId: id, listId: null } });
      const ownInboxes = await tx.ispyInbox.count({ where: { publicationId: id, level: "PUBLICATION", status: { not: "RETIRED" } } });
      if (!p.lists.length || ownMail || ownInboxes) {
        const twin = (await tx.ispyList.findMany({ where: { publicationId: target, deletedAt: null }, select: { id: true, name: true } })).find((l) => canonListName(l.name) === canonListName(p.name));
        const list = twin ?? (await tx.ispyList.create({ data: { publicationId: target, publisherId: targetPub.publisherId, name: p.name.slice(0, 200), category: "FREE_EDITORIAL", kind: "EDITORIAL", linkedCalendarPublicationId: record.id, editorialPubCode: record.code }, select: { id: true } }));
        await tx.ispyEmail.updateMany({ where: { publicationId: id, listId: null }, data: { listId: list.id } });
        await tx.ispyInbox.updateMany({ where: { publicationId: id, level: "PUBLICATION", status: { not: "RETIRED" } }, data: { level: "LIST", listId: list.id } });
      }
      // Lists, mail, inboxes, rules and gurus move to the brand's publication.
      await mergePublicationInto(tx, id, target);
      return true;
    }, { timeout: 120_000 });
    if (ok) {
      converted += 1;
      await appendPlatformAudit({ actorId: null, action: "ispy.publication.made_list", targetType: "ispy_publication", targetId: id, metadata: { why: "organization → publisher, brand → publication, record → list" } });
    }
  }
  return { converted };
}

/** Every Publication Setup record of eligible organizations has its list (no inboxes are made here). */
export async function syncRecordsToLists(organizationIds?: string[]): Promise<{ lists: number }> {
  const records = await ispyDb((tx) =>
    tx.calendarPublication.findMany({ where: { deletedAt: null, status: { not: "retired" }, ...(organizationIds ? { organizationId: { in: organizationIds } } : {}) }, select: { id: true, code: true, dedicatedCode: true, name: true, brandId: true, organizationId: true }, take: 2000 }),
  );
  let lists = 0;
  for (const r of records) {
    const done = await ispyDb((tx) => ensureListForRecord(tx, r), { timeout: 60_000 }).catch(() => null);
    if (done?.created) lists += 1;
  }
  return { lists };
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
 * "Sync with PubCommand" (Admin → iSpy → Publications, and after the iSpy import): old
 * publications that stood for a record become lists, every tracked organization's Publication
 * Setup records get their list under the brand's publication and the organization's publisher,
 * and linked lists are set up in the brands' list assignments. No inboxes are made.
 */
export async function syncWithPubCommand(actorId: string | null): Promise<{ converted: number; lists: number; assignments: number }> {
  const { converted } = await restructureToBrands();
  const { lists } = await syncRecordsToLists(await trackedOrganizations());
  const assignments = await syncListsToAssignments().catch(() => 0);
  await appendPlatformAudit({ actorId, action: "ispy.registry.synced", targetType: "ispy_publisher", targetId: null, metadata: { converted, lists, assignments } });
  return { converted, lists, assignments };
}
