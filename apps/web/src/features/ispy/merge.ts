import { appendOrgAudit, appendPlatformAudit } from "@pubcommand/db";
import { canonListName, findExistingPublication, pickSurvivor, sameRegistryName, suggestMatches } from "../../../../../modules/ispy/index";
import { ispyDb, type IspyTx } from "./db";
import { deleteMachineMailInbox, listMachineMailMessages, machineMailConfig } from "./providers/machinemail";

/**
 * Merging duplicate iSpy publishers and publications, strategically: the record with the
 * mail history survives and gains everything useful from the other one (its Publication
 * Setup / brand / organization links, name as an alias, sender domains and addresses,
 * lists, routing rules, gurus, waiting list candidates, and every email). Inboxes that
 * have received mail move across and keep working; inboxes that never received anything
 * are retired. Nothing with mail is ever deleted.
 */

const DUPLICATE_NOTE = "Duplicate of";

const uniq = (values: readonly (string | null | undefined)[]) => [...new Set(values.map((v) => (v ?? "").trim()).filter(Boolean))];

async function inboxesWithMail(tx: IspyTx, inboxIds: readonly string[]): Promise<Set<string>> {
  if (!inboxIds.length) return new Set();
  const rows = await tx.ispyEmail.groupBy({ by: ["receivedInboxId"], where: { receivedInboxId: { in: [...inboxIds] } }, _count: { _all: true } });
  const routed = await tx.ispyEmail.groupBy({ by: ["inboxId"], where: { inboxId: { in: [...inboxIds] } }, _count: { _all: true } });
  return new Set([...rows.map((r) => r.receivedInboxId), ...routed.map((r) => r.inboxId)].filter((x): x is string => !!x));
}

/** Their mail may now be Internal for a linked organization: refresh notes and lift types. */
async function refreshAfterMerge(tx: IspyTx, where: { publisherId?: string; publicationId?: string }, internal: boolean) {
  const copies = await tx.ispyEmail.findMany({ where: { ...where, copyId: { not: null } }, select: { copyId: true }, distinct: ["copyId"] });
  if (copies.length) await tx.ispyCopy.updateMany({ where: { id: { in: copies.map((c) => c.copyId!) } }, data: { brainSyncedAt: null } });
  if (internal) await tx.ispyEmail.updateMany({ where: { ...where, sendKind: "EXTERNAL" }, data: { sendKind: "INTERNAL" } });
}

export async function mergePublicationInto(tx: IspyTx, fromId: string, intoId: string): Promise<{ inboxesKept: number; inboxesRetired: number; emails: number }> {
  if (fromId === intoId) return { inboxesKept: 0, inboxesRetired: 0, emails: 0 };
  const [from, into] = await Promise.all([
    tx.ispyPublication.findUnique({ where: { id: fromId } }),
    tx.ispyPublication.findUnique({ where: { id: intoId } }),
  ]);
  if (!from || !into) return { inboxesKept: 0, inboxesRetired: 0, emails: 0 };
  // The Publication Setup link is unique: release it from the duplicate first.
  await tx.ispyPublication.update({ where: { id: fromId }, data: { linkedCalendarPublicationId: null, deletedAt: new Date() } });
  await tx.ispyPublication.update({
    where: { id: intoId },
    data: {
      aliases: uniq([...into.aliases, ...from.aliases, from.name !== into.name ? from.name : null]),
      linkedCalendarPublicationId: into.linkedCalendarPublicationId ?? from.linkedCalendarPublicationId,
      linkedBrandId: into.linkedBrandId ?? from.linkedBrandId,
      linkedOrganizationId: into.linkedOrganizationId ?? from.linkedOrganizationId,
      notes: into.notes ?? from.notes,
    },
  });
  const target = { publicationId: intoId, publisherId: into.publisherId };
  // Same-named lists on both sides are one list: keep the survivor's, fold the other in.
  const intoLists = await tx.ispyList.findMany({ where: { publicationId: intoId, deletedAt: null }, select: { id: true, name: true, linkedCalendarPublicationId: true, editorialPubCode: true, dedicatedPubCode: true } });
  for (const l of await tx.ispyList.findMany({ where: { publicationId: fromId, deletedAt: null }, select: { id: true, name: true, linkedCalendarPublicationId: true, editorialPubCode: true, dedicatedPubCode: true, synonyms: true } })) {
    const twin = intoLists.find((x) => canonListName(x.name) === canonListName(l.name));
    if (!twin) continue;
    await tx.ispyEmail.updateMany({ where: { listId: l.id }, data: { listId: twin.id, ...target } });
    await tx.ispyInbox.updateMany({ where: { listId: l.id }, data: { listId: twin.id, ...target } });
    await tx.ispyRoutingRule.updateMany({ where: { listId: l.id }, data: { listId: twin.id, ...target } });
    for (const g of await tx.ispyGuruList.findMany({ where: { listId: l.id } })) {
      if (!(await tx.ispyGuruList.findUnique({ where: { guruId_listId: { guruId: g.guruId, listId: twin.id } } }))) await tx.ispyGuruList.create({ data: { ...g, listId: twin.id } });
      await tx.ispyGuruList.delete({ where: { guruId_listId: { guruId: g.guruId, listId: l.id } } });
    }
    await tx.ispyList.update({
      where: { id: twin.id },
      data: {
        linkedCalendarPublicationId: twin.linkedCalendarPublicationId ?? l.linkedCalendarPublicationId,
        editorialPubCode: twin.editorialPubCode ?? l.editorialPubCode,
        dedicatedPubCode: twin.dedicatedPubCode ?? l.dedicatedPubCode,
      },
    });
    await tx.ispyList.update({ where: { id: l.id }, data: { deletedAt: new Date() } });
  }
  await tx.ispyList.updateMany({ where: { publicationId: fromId, deletedAt: null }, data: target });
  await tx.ispyRoutingRule.updateMany({ where: { publicationId: fromId }, data: target });
  await tx.ispyListCandidate.updateMany({ where: { publicationId: fromId }, data: target });
  const emails = await tx.ispyEmail.updateMany({ where: { publicationId: fromId }, data: target });
  for (const g of await tx.ispyGuruPublication.findMany({ where: { publicationId: fromId } })) {
    const has = await tx.ispyGuruPublication.findUnique({ where: { guruId_publicationId: { guruId: g.guruId, publicationId: intoId } } });
    if (!has) await tx.ispyGuruPublication.create({ data: { ...g, publicationId: intoId } });
    await tx.ispyGuruPublication.delete({ where: { guruId_publicationId: { guruId: g.guruId, publicationId: fromId } } });
  }
  const inboxes = await tx.ispyInbox.findMany({ where: { publicationId: fromId }, select: { id: true, status: true, lastMessageAt: true } });
  const withMail = await inboxesWithMail(tx, inboxes.map((i) => i.id));
  let kept = 0;
  let retired = 0;
  for (const inbox of inboxes) {
    if (withMail.has(inbox.id) || inbox.lastMessageAt) {
      kept += 1;
      await tx.ispyInbox.update({ where: { id: inbox.id }, data: target });
    } else {
      retired += 1;
      await tx.ispyInbox.update({ where: { id: inbox.id }, data: { ...target, status: "RETIRED", statusNote: `${DUPLICATE_NOTE} ${into.name}: never received mail. ${into.name}'s inboxes are used.` } });
    }
  }
  await refreshAfterMerge(tx, { publicationId: intoId }, !!(into.linkedOrganizationId ?? from.linkedOrganizationId));
  return { inboxesKept: kept, inboxesRetired: retired, emails: emails.count };
}

export async function mergePublisherInto(tx: IspyTx, fromId: string, intoId: string): Promise<{ publications: number; emails: number }> {
  if (fromId === intoId) return { publications: 0, emails: 0 };
  const [from, into] = await Promise.all([tx.ispyPublisher.findUnique({ where: { id: fromId } }), tx.ispyPublisher.findUnique({ where: { id: intoId } })]);
  if (!from || !into) return { publications: 0, emails: 0 };
  await tx.ispyPublisher.update({ where: { id: fromId }, data: { deletedAt: new Date() } });
  const linked = into.linkedBrandId ?? from.linkedBrandId;
  await tx.ispyPublisher.update({
    where: { id: intoId },
    data: {
      domains: uniq([...into.domains, ...from.domains]),
      fromAddresses: uniq([...into.fromAddresses, ...from.fromAddresses]),
      excludeBrands: uniq([...into.excludeBrands, ...from.excludeBrands]),
      linkedOrganizationId: into.linkedOrganizationId ?? from.linkedOrganizationId,
      linkedBrandId: linked,
      website: into.website ?? from.website,
      notes: into.notes ?? from.notes,
      isConfirmed: into.isConfirmed || from.isConfirmed,
      ...(linked && (into.type === "COMPETITOR" || into.type === "UNKNOWN") ? { type: "INTERNAL" } : {}),
    },
  });
  const target = { publisherId: intoId };
  const pubs = await tx.ispyPublication.updateMany({ where: { publisherId: fromId }, data: target });
  await tx.ispyList.updateMany({ where: { publisherId: fromId }, data: target });
  await tx.ispyRoutingRule.updateMany({ where: { publisherId: fromId }, data: target });
  await tx.ispyListCandidate.updateMany({ where: { publisherId: fromId }, data: target });
  await tx.ispyGuru.updateMany({ where: { publisherId: fromId }, data: target });
  await tx.ispyAdvertiser.updateMany({ where: { publisherId: fromId }, data: target });
  await tx.ispyPromoSighting.updateMany({ where: { publisherId: fromId }, data: target });
  await tx.ispyTypeCorrection.updateMany({ where: { publisherId: fromId }, data: target });
  await tx.ispyPublisher.updateMany({ where: { parentId: fromId }, data: { parentId: intoId } });
  const emails = await tx.ispyEmail.updateMany({ where: { publisherId: fromId }, data: target });
  // Catch-all inboxes: keep those with mail, retire the empty ones.
  const inboxes = await tx.ispyInbox.findMany({ where: { publisherId: fromId }, select: { id: true, level: true, lastMessageAt: true } });
  const withMail = await inboxesWithMail(tx, inboxes.map((i) => i.id));
  for (const inbox of inboxes) {
    const empty = !withMail.has(inbox.id) && !inbox.lastMessageAt;
    await tx.ispyInbox.update({ where: { id: inbox.id }, data: { ...target, ...(empty && inbox.level === "PUBLISHER_CATCHALL" ? { status: "RETIRED", statusNote: `${DUPLICATE_NOTE} ${into.name}: never received mail.` } : {}) } });
  }
  await refreshAfterMerge(tx, { publisherId: intoId }, !!linked);
  // Publications that are now twins under the same publisher merge too.
  await mergeTwinPublications(tx, intoId);
  return { publications: pubs.count, emails: emails.count };
}

async function publicationMail(tx: IspyTx, ids: readonly string[]): Promise<Map<string, number>> {
  if (!ids.length) return new Map();
  const rows = await tx.ispyEmail.groupBy({ by: ["publicationId"], where: { publicationId: { in: [...ids] } }, _count: { _all: true } });
  return new Map(rows.map((r) => [r.publicationId!, r._count._all]));
}

async function publisherMail(tx: IspyTx, ids: readonly string[]): Promise<Map<string, number>> {
  if (!ids.length) return new Map();
  const rows = await tx.ispyEmail.groupBy({ by: ["publisherId"], where: { publisherId: { in: [...ids] } }, _count: { _all: true } });
  return new Map(rows.map((r) => [r.publisherId!, r._count._all]));
}

/** Same-named publications under one publisher: keep the one with mail, fold the rest in. */
async function mergeTwinPublications(tx: IspyTx, publisherId: string): Promise<number> {
  const pubs = await tx.ispyPublication.findMany({ where: { publisherId, deletedAt: null }, select: { id: true, name: true, createdAt: true, linkedCalendarPublicationId: true } });
  const mail = await publicationMail(tx, pubs.map((p) => p.id));
  const groups = new Map<string, typeof pubs>();
  for (const p of pubs) groups.set(canonListName(p.name), [...(groups.get(canonListName(p.name)) ?? []), p]);
  let merged = 0;
  for (const [key, group] of groups) {
    if (!key || group.length < 2) continue;
    // Two different Publication Setup records are two real publications: leave them.
    if (new Set(group.map((g) => g.linkedCalendarPublicationId).filter(Boolean)).size > 1) continue;
    const survivor = pickSurvivor(group.map((g) => ({ ...g, emails: mail.get(g.id) ?? 0, imported: false })))!;
    for (const g of group) if (g.id !== survivor.id) {
      await mergePublicationInto(tx, g.id, survivor.id);
      merged += 1;
    }
  }
  return merged;
}

type CalRecord = { id: string; code: string; dedicatedCode: string | null; name: string; brandId: string };

async function brandInfo(tx: IspyTx, brandId: string) {
  return tx.brand.findUnique({ where: { id: brandId }, select: { id: true, name: true, organizationId: true, organization: { select: { name: true } } } });
}

/** The existing iSpy publication a Publication Setup record should use, if any. */
export async function existingPublicationFor(tx: IspyTx, record: CalRecord, exceptId?: string): Promise<string | null> {
  const brand = await brandInfo(tx, record.brandId);
  if (!brand) return null;
  // The organization's brands count as one family: Grey Swan's existing lists may sit under the
  // Banyan Hill publisher even though Grey Swan is its own brand in Publication Setup.
  const familyBrandIds = (await tx.brand.findMany({ where: { organizationId: brand.organizationId }, select: { id: true } })).map((b) => b.id);
  const candidates = await tx.ispyPublication.findMany({
    where: { deletedAt: null, linkedCalendarPublicationId: null, ...(exceptId ? { id: { not: exceptId } } : {}), publisher: { deletedAt: null, type: { notIn: ["AFFILIATE", "GROUP"] }, OR: [{ linkedBrandId: null }, { linkedBrandId: { in: familyBrandIds } }] } },
    select: { id: true, name: true, aliases: true, lists: { where: { deletedAt: null }, select: { editorialPubCode: true, dedicatedPubCode: true } }, publisher: { select: { name: true, linkedBrandId: true } } },
  });
  const mail = await publicationMail(tx, candidates.map((c) => c.id));
  return findExistingPublication(
    record,
    { name: brand.name, orgName: brand.organization.name },
    candidates.map((c) => ({
      id: c.id,
      name: c.name,
      aliases: c.aliases,
      codes: c.lists.flatMap((l) => [l.editorialPubCode, l.dedicatedPubCode]).filter((x): x is string => !!x),
      publisherName: c.publisher.name,
      // A publisher of a sister brand counts as this brand's (same organization).
      publisherBrandId: c.publisher.linkedBrandId ? record.brandId : null,
      emails: mail.get(c.id) ?? 0,
    })),
  );
}

/** Move a publication, with its lists, inboxes, rules, candidates and mail, under another publisher. */
export async function movePublicationTo(tx: IspyTx, publicationId: string, publisherId: string): Promise<void> {
  const target = { publisherId };
  await tx.ispyPublication.update({ where: { id: publicationId }, data: target });
  await tx.ispyList.updateMany({ where: { publicationId }, data: target });
  await tx.ispyInbox.updateMany({ where: { publicationId }, data: target });
  await tx.ispyRoutingRule.updateMany({ where: { publicationId }, data: target });
  await tx.ispyListCandidate.updateMany({ where: { publicationId }, data: target });
  await tx.ispyEmail.updateMany({ where: { publicationId }, data: target });
}

/** Link an existing publication (and its publisher, if unlinked) to a Publication Setup record. */
export async function linkExisting(tx: IspyTx, publicationId: string, record: CalRecord): Promise<void> {
  const brand = await brandInfo(tx, record.brandId);
  if (!brand) return;
  await tx.ispyPublication.updateMany({ where: { linkedCalendarPublicationId: record.id, NOT: { id: publicationId } }, data: { linkedCalendarPublicationId: null } });
  const pub = await tx.ispyPublication.update({ where: { id: publicationId }, data: { linkedCalendarPublicationId: record.id, linkedBrandId: record.brandId, linkedOrganizationId: brand.organizationId }, select: { publisherId: true } });
  const publisher = await tx.ispyPublisher.findUnique({ where: { id: pub.publisherId }, select: { linkedBrandId: true, type: true } });
  if (publisher && !publisher.linkedBrandId) {
    // Link it to the organization's brand that carries its name (Banyan Hill Publishing →
    // Banyan Hill), falling back to the record's brand.
    const name = (await tx.ispyPublisher.findUnique({ where: { id: pub.publisherId }, select: { name: true } }))?.name ?? "";
    const brands = await tx.brand.findMany({ where: { organizationId: brand.organizationId }, select: { id: true, name: true } });
    const own = brands.find((b) => sameRegistryName(name, b.name))?.id ?? record.brandId;
    await tx.ispyPublisher.update({ where: { id: pub.publisherId }, data: { linkedBrandId: own, linkedOrganizationId: brand.organizationId, ...(publisher.type === "COMPETITOR" || publisher.type === "UNKNOWN" ? { type: "INTERNAL" } : {}) } });
  }
  await refreshAfterMerge(tx, { publicationId }, true);
}

/** The publisher a brand's new publication goes under: its busiest linked publisher, or an unlinked one with its name. */
export async function publisherForBrand(tx: IspyTx, brandId: string): Promise<string | null> {
  const brand = await brandInfo(tx, brandId);
  if (!brand) return null;
  const rows = await tx.ispyPublisher.findMany({ where: { deletedAt: null, type: { notIn: ["AFFILIATE", "GROUP"] }, OR: [{ linkedBrandId: brandId }, { linkedBrandId: null }] }, select: { id: true, name: true, linkedBrandId: true, legacyId: true, createdAt: true } });
  const mine = rows.filter((r) => r.linkedBrandId === brandId || sameRegistryName(r.name, brand.name) || sameRegistryName(r.name, brand.organization.name));
  const mail = await publisherMail(tx, mine.map((r) => r.id));
  const best = pickSurvivor(mine.map((r) => ({ ...r, emails: mail.get(r.id) ?? 0, imported: !!r.legacyId })));
  if (best && !best.linkedBrandId) {
    const row = await tx.ispyPublisher.findUnique({ where: { id: best.id }, select: { type: true } });
    await tx.ispyPublisher.update({ where: { id: best.id }, data: { linkedBrandId: brandId, linkedOrganizationId: brand.organizationId, ...(row?.type === "COMPETITOR" || row?.type === "UNKNOWN" ? { type: "INTERNAL" } : {}) } });
  }
  return best?.id ?? null;
}

/**
 * Fold duplicates that organization set-up created into the records that already had mail.
 * A duplicate publication is one linked to a Publication Setup record with no mail of its
 * own while an existing publication of that brand (with mail) matches the record. A
 * duplicate publisher is a set-up one with no mail and no iSpy history, linked to a brand
 * that has another publisher with mail. Idempotent; runs on set-up and every inbox poll.
 */
export async function resolveSetupDuplicates(options: { brandId?: string; actorId?: string | null } = {}): Promise<{ publications: number; publishers: number; inboxesDeleted: number }> {
  const result = await ispyDb(async (tx) => {
    let publications = 0;
    let publishers = 0;
    const linked = await tx.ispyPublication.findMany({
      where: { deletedAt: null, linkedCalendarPublicationId: { not: null }, ...(options.brandId ? { linkedBrandId: options.brandId } : {}) },
      select: { id: true, name: true, publisherId: true, linkedCalendarPublicationId: true, publisher: { select: { linkedBrandId: true } } },
    });
    const mail = await publicationMail(tx, linked.map((p) => p.id));
    const merges: { from: string; into: string; name: string }[] = [];
    for (const p of linked) {
      if (mail.get(p.id)) continue;
      const record = await tx.calendarPublication.findUnique({ where: { id: p.linkedCalendarPublicationId! }, select: { id: true, code: true, dedicatedCode: true, name: true, brandId: true } });
      if (!record) continue;
      const into = await existingPublicationFor(tx, record, p.id);
      if (!into || !(await publicationMail(tx, [into])).get(into)) continue;
      await mergePublicationInto(tx, p.id, into);
      // The record's brand owns the publication: if the existing one sits under another
      // brand's publisher (Grey Swan under Banyan Hill), move it, lists, inboxes and mail.
      const intoPublisher = (await tx.ispyPublication.findUnique({ where: { id: into }, select: { publisher: { select: { id: true, linkedBrandId: true } } } }))!.publisher;
      if (p.publisher.linkedBrandId === record.brandId && intoPublisher.linkedBrandId !== record.brandId) await movePublicationTo(tx, into, p.publisherId);
      await linkExisting(tx, into, record);
      merges.push({ from: p.id, into, name: p.name });
      publications += 1;
    }
    // Empty set-up publishers next to a publisher of the same brand that has mail.
    const brandIds = options.brandId ? [options.brandId] : uniq((await tx.ispyPublisher.findMany({ where: { deletedAt: null, linkedBrandId: { not: null }, legacyId: null }, select: { linkedBrandId: true } })).map((r) => r.linkedBrandId));
    const publisherMerges: { from: string; into: string }[] = [];
    for (const brandId of brandIds) {
      const rows = await tx.ispyPublisher.findMany({ where: { deletedAt: null, linkedBrandId: brandId, type: { notIn: ["AFFILIATE", "GROUP"] } }, select: { id: true, legacyId: true, createdAt: true } });
      if (rows.length < 2) continue;
      const pm = await publisherMail(tx, rows.map((r) => r.id));
      const survivor = pickSurvivor(rows.map((r) => ({ ...r, emails: pm.get(r.id) ?? 0, imported: !!r.legacyId })))!;
      if (!survivor.emails) continue;
      for (const r of rows) {
        if (r.id === survivor.id || r.legacyId || pm.get(r.id)) continue;
        await mergePublisherInto(tx, r.id, survivor.id);
        publisherMerges.push({ from: r.id, into: survivor.id });
        publishers += 1;
      }
    }
    return { publications, publishers, merges, publisherMerges };
  }, { timeout: 180_000 });
  for (const m of result.merges) await appendPlatformAudit({ actorId: options.actorId ?? null, action: "ispy.publication.merged", targetType: "ispy_publication", targetId: m.into, metadata: { fromId: m.from, why: "set-up duplicate" } });
  for (const m of result.publisherMerges) await appendPlatformAudit({ actorId: options.actorId ?? null, action: "ispy.publisher.merged", targetType: "ispy_publisher", targetId: m.into, metadata: { fromId: m.from, why: "set-up duplicate" } });
  const inboxes = await deleteDuplicateInboxes().catch(() => ({ deleted: 0, kept: 0 }));
  return { publications: result.publications, publishers: result.publishers, inboxesDeleted: inboxes.deleted };
}

/**
 * Duplicate inboxes (retired by a merge because they never received mail) are deleted for
 * good, in MachineMail and here. Checked again first: one that has mail in iSpy or in
 * MachineMail is kept (retired), so nothing is ever lost.
 */
export async function deleteDuplicateInboxes(): Promise<{ deleted: number; kept: number }> {
  const rows = await ispyDb((tx) => tx.ispyInbox.findMany({ where: { status: "RETIRED", statusNote: { startsWith: DUPLICATE_NOTE } }, select: { id: true, address: true, externalId: true, provider: true, lastMessageAt: true } }));
  const config = machineMailConfig();
  let deleted = 0;
  let kept = 0;
  for (const inbox of rows) {
    const stored = await ispyDb((tx) => tx.ispyEmail.count({ where: { OR: [{ receivedInboxId: inbox.id }, { inboxId: inbox.id }] } }));
    if (stored || inbox.lastMessageAt) {
      kept += 1;
      await ispyDb((tx) => tx.ispyInbox.update({ where: { id: inbox.id }, data: { statusNote: "Retired: kept because it has mail." } }));
      continue;
    }
    if (inbox.provider === "MACHINEMAIL") {
      if (!config) continue;
      const mailbox = inbox.externalId ?? inbox.address;
      try {
        if ((await listMachineMailMessages(config, mailbox, null, undefined, 1)).length) {
          kept += 1;
          await ispyDb((tx) => tx.ispyInbox.update({ where: { id: inbox.id }, data: { statusNote: "Retired: kept because MachineMail has mail in it." } }));
          continue;
        }
        await deleteMachineMailInbox(config, mailbox);
      } catch (error) {
        console.error("[ispy] could not delete duplicate inbox", inbox.address, error);
        continue;
      }
    }
    await ispyDb((tx) => tx.ispyInbox.delete({ where: { id: inbox.id } }));
    await appendPlatformAudit({ actorId: null, action: "ispy.inbox.deleted", targetType: "ispy_inbox", targetId: inbox.id, metadata: { why: "duplicate, never received mail" } });
    deleted += 1;
  }
  return { deleted, kept };
}

/** A set-up publication with no mail, and the existing publications it most likely duplicates. */
export type DuplicateReview = {
  id: string;
  name: string;
  feed: string;
  orgName: string;
  brandName: string;
  record: { id: string; code: string; name: string };
  inboxes: string[];
  suggestions: { id: string; name: string; publisherName: string; emails: number; why: string; linkedElsewhere: string | null; otherOrg: boolean }[];
};

/** For Admin → iSpy → Publications: set-up publications that may be duplicates, with suggested matches. */
export async function reviewDuplicates(limit = 100): Promise<DuplicateReview[]> {
  return ispyDb(async (tx) => {
    const setUp = await tx.ispyPublication.findMany({
      where: { deletedAt: null, linkedCalendarPublicationId: { not: null } },
      select: { id: true, name: true, linkedCalendarPublicationId: true, publisher: { select: { feed: true, linkedBrandId: true } }, inboxes: { where: { status: { not: "RETIRED" } }, select: { address: true } } },
    });
    const mail = await publicationMail(tx, setUp.map((p) => p.id));
    const empty = setUp.filter((p) => !mail.get(p.id)).slice(0, limit);
    if (!empty.length) return [];
    const records = await tx.calendarPublication.findMany({ where: { id: { in: empty.map((p) => p.linkedCalendarPublicationId!) } }, select: { id: true, code: true, dedicatedCode: true, name: true, brandId: true, organizationId: true } });
    const recordById = new Map(records.map((r) => [r.id, r]));
    const brands = await tx.brand.findMany({ where: { organizationId: { in: [...new Set(records.map((r) => r.organizationId))] } }, select: { id: true, name: true, organizationId: true, organization: { select: { name: true } } } });
    const brandById = new Map(brands.map((b) => [b.id, b]));
    const all = await tx.ispyPublication.findMany({
      where: { deletedAt: null, publisher: { deletedAt: null, type: { notIn: ["AFFILIATE"] } } },
      select: { id: true, name: true, aliases: true, linkedCalendarPublicationId: true, lists: { where: { deletedAt: null }, select: { editorialPubCode: true, dedicatedPubCode: true } }, publisher: { select: { name: true, feed: true, linkedBrandId: true } } },
    });
    const allMail = await publicationMail(tx, all.map((p) => p.id));
    const withMail = all.filter((p) => allMail.get(p.id));
    const linkedRecords = await tx.calendarPublication.findMany({ where: { id: { in: withMail.map((p) => p.linkedCalendarPublicationId).filter((x): x is string => !!x) } }, select: { id: true, name: true, brandId: true, organizationId: true } });
    const linkedOrg = new Map(linkedRecords.map((r) => [r.id, r.organizationId]));
    const otherBrands = new Map((await tx.brand.findMany({ where: { id: { in: [...new Set(linkedRecords.map((r) => r.brandId))] } }, select: { id: true, name: true } })).map((b) => [b.id, b.name]));
    const linkedName = new Map(linkedRecords.map((r) => [r.id, `${otherBrands.get(r.brandId) ?? "brand"} · ${r.name}`]));
    return empty.flatMap((p) => {
      const record = recordById.get(p.linkedCalendarPublicationId!);
      if (!record) return [];
      const family = new Set(brands.filter((b) => b.organizationId === record.organizationId).map((b) => b.id));
      const brand = brandById.get(record.brandId);
      const suggestions = suggestMatches(
        record,
        withMail
          .filter((c) => c.id !== p.id && c.publisher.feed === p.publisher.feed)
          .map((c) => ({ id: c.id, name: c.name, aliases: c.aliases, codes: c.lists.flatMap((l) => [l.editorialPubCode, l.dedicatedPubCode]).filter((x): x is string => !!x), emails: allMail.get(c.id) ?? 0, sameFamily: !c.publisher.linkedBrandId || family.has(c.publisher.linkedBrandId), publisherName: c.publisher.name, linkedTo: c.linkedCalendarPublicationId })),
      );
      return [
        {
          id: p.id,
          name: p.name,
          feed: p.publisher.feed,
          orgName: brand?.organization.name ?? "",
          brandName: brand?.name ?? "",
          record: { id: record.id, code: record.code, name: record.name },
          inboxes: p.inboxes.map((i) => i.address),
          // A match already linked to ANOTHER organization's record is that organization's: no merge offered.
          suggestions: suggestions.map((s) => ({ id: s.id, name: s.name, publisherName: s.publisherName, emails: s.emails, why: s.why, linkedElsewhere: s.linkedTo ? (linkedName.get(s.linkedTo) ?? "another record") : null, otherOrg: !!s.linkedTo && linkedOrg.get(s.linkedTo) !== record.organizationId })),
        },
      ];
    });
  });
}

/**
 * Staff merge: fold publication `fromId` into `intoId` (the one with the mail history). The
 * survivor takes the duplicate's Publication Setup record (replacing an older link), moves under
 * that record's brand publisher when it sits under another brand, and empty duplicate inboxes
 * are deleted.
 */
export async function mergePublications(fromId: string, intoId: string, actorId: string | null): Promise<{ ok: true; inboxesDeleted: number } | { error: string }> {
  if (fromId === intoId) return { error: "Pick a different publication to merge into." };
  const done = await ispyDb(async (tx) => {
    const from = await tx.ispyPublication.findUnique({ where: { id: fromId }, select: { id: true, deletedAt: true, publisherId: true, linkedCalendarPublicationId: true, publisher: { select: { linkedBrandId: true } } } });
    const into = await tx.ispyPublication.findUnique({ where: { id: intoId }, select: { id: true, deletedAt: true } });
    if (!from || from.deletedAt || !into || into.deletedAt) return { error: "One of those publications no longer exists." } as const;
    const recordId = from.linkedCalendarPublicationId;
    if (recordId) {
      const [record, intoLink] = await Promise.all([
        tx.calendarPublication.findUnique({ where: { id: recordId }, select: { organizationId: true } }),
        tx.ispyPublication.findUnique({ where: { id: intoId }, select: { linkedCalendarPublicationId: true } }),
      ]);
      const other = intoLink?.linkedCalendarPublicationId ? await tx.calendarPublication.findUnique({ where: { id: intoLink.linkedCalendarPublicationId }, select: { organizationId: true } }) : null;
      if (other && record && other.organizationId !== record.organizationId) return { error: "That publication belongs to another organization's Publication Setup. Remove this copy instead." } as const;
    }
    // The duplicate's record wins: release the survivor's older link first (it is unique).
    if (recordId) await tx.ispyPublication.update({ where: { id: intoId }, data: { linkedCalendarPublicationId: null } });
    await mergePublicationInto(tx, fromId, intoId);
    if (recordId) {
      const record = await tx.calendarPublication.findUnique({ where: { id: recordId }, select: { id: true, code: true, dedicatedCode: true, name: true, brandId: true } });
      if (record) {
        const intoPublisher = (await tx.ispyPublication.findUnique({ where: { id: intoId }, select: { publisher: { select: { linkedBrandId: true } } } }))!.publisher;
        if (from.publisher.linkedBrandId === record.brandId && intoPublisher.linkedBrandId !== record.brandId) await movePublicationTo(tx, intoId, from.publisherId);
        await linkExisting(tx, intoId, record);
      }
    }
    return { ok: true } as const;
  }, { timeout: 120_000 });
  if (done.error) return { error: done.error };
  await appendPlatformAudit({ actorId, action: "ispy.publication.merged", targetType: "ispy_publication", targetId: intoId, metadata: { fromId, why: "staff" } });
  // Empty set-up publishers left behind merge too; then the never-used inboxes go.
  await resolveSetupDuplicates({ actorId }).catch(() => undefined);
  const inboxes = await deleteDuplicateInboxes().catch(() => ({ deleted: 0, kept: 0 }));
  return { ok: true, inboxesDeleted: inboxes.deleted };
}

/** Staff merge of two publishers (the survivor keeps its mail history and gains everything). */
export async function mergePublishers(fromId: string, intoId: string, actorId: string | null): Promise<{ ok: true; inboxesDeleted: number } | { error: string }> {
  if (fromId === intoId) return { error: "Pick a different publisher to merge into." };
  const done = await ispyDb(async (tx) => {
    const [from, into] = await Promise.all([tx.ispyPublisher.findUnique({ where: { id: fromId }, select: { deletedAt: true } }), tx.ispyPublisher.findUnique({ where: { id: intoId }, select: { deletedAt: true } })]);
    if (!from || from.deletedAt || !into || into.deletedAt) return { error: "One of those publishers no longer exists." } as const;
    await mergePublisherInto(tx, fromId, intoId);
    return { ok: true } as const;
  }, { timeout: 120_000 });
  if (done.error) return { error: done.error };
  await appendPlatformAudit({ actorId, action: "ispy.publisher.merged", targetType: "ispy_publisher", targetId: intoId, metadata: { fromId, why: "staff" } });
  const inboxes = await deleteDuplicateInboxes().catch(() => ({ deleted: 0, kept: 0 }));
  return { ok: true, inboxesDeleted: inboxes.deleted };
}

/** Remove a publication from iSpy (staff). It keeps its Publication Setup link so it is not re-added. */
export async function removePublication(id: string): Promise<{ inboxesDeleted: number }> {
  await ispyDb(async (tx) => {
    await tx.ispyPublication.update({ where: { id }, data: { deletedAt: new Date() } });
    const inboxes = await tx.ispyInbox.findMany({ where: { publicationId: id, status: { not: "RETIRED" } }, select: { id: true, lastMessageAt: true } });
    const withMail = await inboxesWithMail(tx, inboxes.map((i) => i.id));
    for (const inbox of inboxes) {
      const empty = !withMail.has(inbox.id) && !inbox.lastMessageAt;
      await tx.ispyInbox.update({ where: { id: inbox.id }, data: { status: "RETIRED", statusNote: empty ? `${DUPLICATE_NOTE} a removed publication: never received mail.` : "Retired with its publication." } });
    }
  });
  const inboxes = await deleteDuplicateInboxes().catch(() => ({ deleted: 0, kept: 0 }));
  return { inboxesDeleted: inboxes.deleted };
}

/** Move a list (with its mail, inboxes and rules) under another publication, of any publisher. */
export async function moveListTo(listId: string, publicationId: string, actorId: string | null): Promise<{ ok: true } | { error: string }> {
  const done = await ispyDb(async (tx) => {
    const [list, pub] = await Promise.all([
      tx.ispyList.findUnique({ where: { id: listId }, select: { deletedAt: true, publicationId: true } }),
      tx.ispyPublication.findUnique({ where: { id: publicationId }, select: { deletedAt: true, publisherId: true, linkedCalendarPublicationId: true, name: true } }),
    ]);
    if (!list || list.deletedAt || !pub || pub.deletedAt) return { error: "That list or publication no longer exists." };
    if (list.publicationId === publicationId) return { error: `It is already under ${pub.name}.` };
    const target = { publicationId, publisherId: pub.publisherId };
    await tx.ispyList.update({ where: { id: listId }, data: { ...target, linkedCalendarPublicationId: pub.linkedCalendarPublicationId } });
    await tx.ispyEmail.updateMany({ where: { listId }, data: target });
    await tx.ispyInbox.updateMany({ where: { listId }, data: target });
    await tx.ispyRoutingRule.updateMany({ where: { listId }, data: target });
    await refreshAfterMerge(tx, { publicationId }, !!pub.linkedCalendarPublicationId);
    return { ok: true as const };
  }, { timeout: 120_000 });
  if ("error" in done && done.error) return { error: done.error };
  await appendPlatformAudit({ actorId, action: "ispy.list.moved", targetType: "ispy_list", targetId: listId, metadata: { publicationId } });
  await syncListsToAssignments().catch(() => undefined);
  return { ok: true };
}

/**
 * Turn a publication into a list of another one (Grey Swan Daily → a list of Grey Swan
 * Fraternity). A list with its name is added there (or the same-named one is used), its own
 * mail and its publication inbox become that list's, its other lists move across, and the
 * new list keeps its Publication Setup record so set-up does not add the publication back.
 */
export async function makeListOf(fromId: string, intoId: string, actorId: string | null): Promise<{ ok: true; inboxesDeleted: number } | { error: string }> {
  if (fromId === intoId) return { error: "Pick a different publication." };
  const done = await ispyDb(async (tx) => {
    const [from, into] = await Promise.all([
      tx.ispyPublication.findUnique({ where: { id: fromId }, select: { deletedAt: true, name: true, linkedCalendarPublicationId: true } }),
      tx.ispyPublication.findUnique({ where: { id: intoId }, select: { deletedAt: true, publisherId: true, linkedCalendarPublicationId: true } }),
    ]);
    if (!from || from.deletedAt || !into || into.deletedAt) return { error: "One of those publications no longer exists." };
    const recordId = from.linkedCalendarPublicationId;
    const record = recordId ? await tx.calendarPublication.findUnique({ where: { id: recordId }, select: { code: true, dedicatedCode: true } }) : null;
    const target = { publicationId: intoId, publisherId: into.publisherId };
    const twin = (await tx.ispyList.findMany({ where: { publicationId: intoId, deletedAt: null }, select: { id: true, name: true } })).find((l) => canonListName(l.name) === canonListName(from.name));
    const list = twin
      ? await tx.ispyList.update({ where: { id: twin.id }, data: { linkedCalendarPublicationId: recordId ?? undefined }, select: { id: true } })
      : await tx.ispyList.create({ data: { ...target, name: from.name.slice(0, 200), category: "FREE_EDITORIAL", linkedCalendarPublicationId: recordId ?? into.linkedCalendarPublicationId, editorialPubCode: record?.code ?? null, dedicatedPubCode: record?.dedicatedCode ?? null }, select: { id: true } });
    // Its own mail (not on one of its lists) and its publication inbox now belong to the list.
    await tx.ispyEmail.updateMany({ where: { publicationId: fromId, listId: null }, data: { ...target, listId: list.id } });
    await tx.ispyInbox.updateMany({ where: { publicationId: fromId, level: "PUBLICATION", status: { not: "RETIRED" } }, data: { ...target, level: "LIST", listId: list.id } });
    // The record stays with the list, not the publication it joins.
    await tx.ispyPublication.update({ where: { id: fromId }, data: { linkedCalendarPublicationId: null } });
    await mergePublicationInto(tx, fromId, intoId);
    return { ok: true as const };
  }, { timeout: 120_000 });
  if ("error" in done && done.error) return { error: done.error };
  await appendPlatformAudit({ actorId, action: "ispy.publication.made_list", targetType: "ispy_publication", targetId: fromId, metadata: { intoId } });
  await syncListsToAssignments().catch(() => undefined);
  const inboxes = await deleteDuplicateInboxes().catch(() => ({ deleted: 0, kept: 0 }));
  return { ok: true, inboxesDeleted: inboxes.deleted };
}

/**
 * iSpy lists linked to a Publication Setup record are set up in that organization too: a list
 * assignment (Editorial → Stats) from the list's name to the record's code, when the brand has
 * none for that name. Existing assignments are never changed.
 */
export async function syncListsToAssignments(): Promise<number> {
  const made = await ispyDb(async (tx) => {
    const lists = await tx.ispyList.findMany({ where: { deletedAt: null, linkedCalendarPublicationId: { not: null }, isIgnored: false }, select: { name: true, linkedCalendarPublicationId: true } });
    if (!lists.length) return [] as { organizationId: string; id: string }[];
    const records = await tx.calendarPublication.findMany({ where: { id: { in: [...new Set(lists.map((l) => l.linkedCalendarPublicationId!))] }, deletedAt: null }, select: { id: true, code: true, brandId: true, organizationId: true } });
    const recordById = new Map(records.map((r) => [r.id, r]));
    const existing = await tx.calendarListMapping.findMany({ where: { brandId: { in: [...new Set(records.map((r) => r.brandId))] } }, select: { brandId: true, labelKey: true } });
    const have = new Set(existing.map((m) => `${m.brandId}:${m.labelKey}`));
    const out: { organizationId: string; id: string }[] = [];
    for (const l of lists) {
      const r = recordById.get(l.linkedCalendarPublicationId!);
      const label = l.name.replace(/\s+/g, " ").trim().slice(0, 200);
      const key = label.toLowerCase();
      if (!r || !key || have.has(`${r.brandId}:${key}`)) continue;
      have.add(`${r.brandId}:${key}`);
      const row = await tx.calendarListMapping.create({ data: { organizationId: r.organizationId, brandId: r.brandId, labelKey: key, label, pubCode: r.code }, select: { id: true } });
      out.push({ organizationId: r.organizationId, id: row.id });
    }
    return out;
  }, { timeout: 120_000 });
  for (const m of made) await appendOrgAudit(m.organizationId, { actorId: null, action: "calendar.list_mapping.saved", targetType: "calendar_list_mapping", targetId: m.id, metadata: { source: "ispy" } });
  return made.length;
}
