import { appendOrgAudit, appendPlatformAudit } from "@pubcommand/db";
import { canonListName, cleanFeeds, pickSurvivor, publisherFeeds } from "../../../../../modules/ispy/index";
import { clearRegistryCache } from "../promo-model/registry-links";
import { ispyDb, type IspyTx } from "./db";
import { pushRegistryToSetup, warningText } from "./setup-sync";
import { markCopiesStale, placeListUnder } from "./structure";
import { deleteMachineMailInbox, listMachineMailMessages, machineMailConfig } from "./providers/machinemail";
import { markSystemWrite } from "../calendar/system-write";

/**
 * Merging duplicate iSpy publishers and publications, strategically: the record with the
 * mail history survives and gains everything useful from the other one (its Publication
 * Setup / brand / organization links, name as an alias, sender domains and addresses,
 * lists, routing rules, gurus, waiting list candidates, and every email). Inboxes that
 * have received mail move across and keep working; inboxes that never received anything
 * are retired. Nothing with mail is ever deleted.
 */

const DUPLICATE_NOTE = "Duplicate of";
const FEED_REFUSAL = "They are in different feeds (FinPub and Health): records of different feeds can't be merged.";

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

export async function mergePublicationInto(
  tx: IspyTx,
  fromId: string,
  intoId: string,
): Promise<{ inboxesKept: number; inboxesRetired: number; emails: number; copyIdeas: number; copyPlatforms: number; calendarEvents: number }> {
  const none = { inboxesKept: 0, inboxesRetired: 0, emails: 0, copyIdeas: 0, copyPlatforms: 0, calendarEvents: 0 };
  if (fromId === intoId) return none;
  const [from, into] = await Promise.all([
    tx.ispyPublication.findUnique({ where: { id: fromId } }),
    tx.ispyPublication.findUnique({ where: { id: intoId } }),
  ]);
  if (!from || !into) return none;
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
    // Mailing sends keep their sender as publisher (the sheet's affiliate): only the list and publication move.
    await tx.mailingSend.updateMany({ where: { listId: l.id }, data: { listId: twin.id, publicationId: intoId } });
    // Calendar issues mailing to the folded list mail to its twin.
    await markSystemWrite(tx);
    await tx.calendarIssue.updateMany({ where: { listId: l.id }, data: { listId: twin.id } });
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
  // Promos link the registry by id: they follow the survivor (and its publisher).
  await tx.promo.updateMany({ where: { publicationRefId: fromId }, data: { publicationRefId: intoId, publisherRefId: into.publisherId } });
  await tx.promoTrainingExample.updateMany({ where: { publicationRefId: fromId }, data: { publicationRefId: intoId } });
  // Copy tools link the registry by id too: big ideas and copy platforms follow the survivor.
  // Counts only (they land in the merge audit): ideas are private, so no titles or ids.
  const copyIdeas = (await tx.copyIdea.updateMany({ where: { publicationId: fromId }, data: { publicationId: intoId } })).count;
  const copyPlatforms = (await tx.copyPlatform.updateMany({ where: { publicationId: fromId }, data: { publicationId: intoId } })).count;
  // Calendar events (and the repeating series that plan more of them) follow the survivor.
  const calendarEvents = (await tx.calendarEvent.updateMany({ where: { publicationId: fromId }, data: { publicationId: intoId } })).count;
  await tx.$executeRaw`UPDATE calendar_series SET profile = jsonb_set(profile, '{publicationId}', to_jsonb(${intoId}::text)) WHERE profile->>'publicationId' = ${fromId}`;
  if (from.publisherId !== into.publisherId) {
    // Mail moving to another publisher: its promo sightings and type fixes follow it.
    await tx.$executeRaw`UPDATE ispy_promo_sightings s SET publisher_id = ${into.publisherId}::uuid FROM ispy_emails e WHERE s.email_id = e.id AND e.publication_id = ${fromId}::uuid AND s.publisher_id IS DISTINCT FROM ${into.publisherId}::uuid`;
    await tx.$executeRaw`UPDATE ispy_type_corrections c SET publisher_id = ${into.publisherId}::uuid FROM ispy_emails e WHERE c.email_id = e.id AND e.publication_id = ${fromId}::uuid AND c.publisher_id IS DISTINCT FROM ${into.publisherId}::uuid`;
  }
  const emails = await tx.ispyEmail.updateMany({ where: { publicationId: fromId }, data: target });
  await tx.mailingSend.updateMany({ where: { publicationId: fromId }, data: { publicationId: intoId } });
  for (const g of await tx.ispyGuruPublication.findMany({ where: { publicationId: fromId } })) {
    const has = await tx.ispyGuruPublication.findUnique({ where: { guruId_publicationId: { guruId: g.guruId, publicationId: intoId } } });
    if (!has) await tx.ispyGuruPublication.create({ data: { ...g, publicationId: intoId } });
    await tx.ispyGuruPublication.delete({ where: { guruId_publicationId: { guruId: g.guruId, publicationId: fromId } } });
  }
  const inboxes = await tx.ispyInbox.findMany({ where: { publicationId: fromId }, select: { id: true, status: true, lastMessageAt: true, level: true } });
  const withMail = await inboxesWithMail(tx, inboxes.map((i) => i.id));
  let kept = 0;
  let retired = 0;
  for (const inbox of inboxes) {
    // A list's inbox moves with its list (it may be waiting for its first email); only an unused
    // publication-level inbox of the duplicate goes.
    if (withMail.has(inbox.id) || inbox.lastMessageAt || inbox.level !== "PUBLICATION") {
      kept += 1;
      await tx.ispyInbox.update({ where: { id: inbox.id }, data: target });
    } else {
      retired += 1;
      await tx.ispyInbox.update({ where: { id: inbox.id }, data: { ...target, status: "RETIRED", statusNote: `${DUPLICATE_NOTE} ${into.name}: never received mail. ${into.name}'s inboxes are used.` } });
    }
  }
  await refreshAfterMerge(tx, { publicationId: intoId }, !!(into.linkedOrganizationId ?? from.linkedOrganizationId));
  return { inboxesKept: kept, inboxesRetired: retired, emails: emails.count, copyIdeas, copyPlatforms, calendarEvents };
}

export async function mergePublisherInto(tx: IspyTx, fromId: string, intoId: string): Promise<{ publications: number; emails: number; promos: number; gurus: number }> {
  if (fromId === intoId) return { publications: 0, emails: 0, promos: 0, gurus: 0 };
  const [from, into] = await Promise.all([tx.ispyPublisher.findUnique({ where: { id: fromId } }), tx.ispyPublisher.findUnique({ where: { id: intoId } })]);
  if (!from || !into) return { publications: 0, emails: 0, promos: 0, gurus: 0 };
  // Soft delete only: the loser stays as a removed row (its id may be linked from history), never a hard delete.
  await tx.ispyPublisher.update({ where: { id: fromId }, data: { deletedAt: new Date() } });
  const linked = into.linkedBrandId ?? from.linkedBrandId;
  await tx.ispyPublisher.update({
    where: { id: intoId },
    data: {
      // The loser's name (and its aliases) stay findable as aliases of the survivor (Reporting and promo text match on them).
      aliases: uniq([...into.aliases, ...from.aliases, from.name.trim().toLowerCase() !== into.name.trim().toLowerCase() ? from.name : null]).filter((a) => a.toLowerCase() !== into.name.trim().toLowerCase()),
      domains: uniq([...into.domains, ...from.domains]),
      fromAddresses: uniq([...into.fromAddresses, ...from.fromAddresses]),
      excludeBrands: uniq([...into.excludeBrands, ...from.excludeBrands]),
      linkedOrganizationId: into.linkedOrganizationId ?? from.linkedOrganizationId,
      linkedBrandId: linked,
      website: into.website ?? from.website,
      notes: into.notes ?? from.notes,
      isConfirmed: into.isConfirmed || from.isConfirmed,
      // Two groups merged: the kept group keeps every niche either had (Agora: FinPub and Health).
      ...(into.type === "GROUP" && from.type === "GROUP" ? { feeds: cleanFeeds([...publisherFeeds(into), ...publisherFeeds(from)]) } : {}),
      ...(linked && (into.type === "COMPETITOR" || into.type === "UNKNOWN") ? { type: "INTERNAL" } : {}),
    },
  });
  const target = { publisherId: intoId };
  // Its brands come along; a brand both have (same PubCommand brand or name) becomes one.
  const intoBrands = await tx.ispyBrand.findMany({ where: { publisherId: intoId, deletedAt: null }, select: { id: true, name: true, linkedBrandId: true } });
  for (const b of await tx.ispyBrand.findMany({ where: { publisherId: fromId, deletedAt: null }, select: { id: true, name: true, linkedBrandId: true } })) {
    const twin = intoBrands.find((x) => (b.linkedBrandId && x.linkedBrandId === b.linkedBrandId) || canonListName(x.name) === canonListName(b.name));
    if (twin) {
      await tx.ispyPublication.updateMany({ where: { brandId: b.id }, data: { brandId: twin.id } });
      await tx.ispyBrand.update({ where: { id: b.id }, data: { deletedAt: new Date() } });
      if (!twin.linkedBrandId && b.linkedBrandId) await tx.ispyBrand.update({ where: { id: twin.id }, data: { linkedBrandId: b.linkedBrandId } });
      await linkBrandPublications(tx, twin.id);
    } else await tx.ispyBrand.update({ where: { id: b.id }, data: target });
  }
  const pubs = await tx.ispyPublication.updateMany({ where: { publisherId: fromId }, data: target });
  await tx.ispyList.updateMany({ where: { publisherId: fromId }, data: target });
  await tx.ispyRoutingRule.updateMany({ where: { publisherId: fromId }, data: target });
  await tx.ispyListCandidate.updateMany({ where: { publisherId: fromId }, data: target });
  const gurus = await tx.ispyGuru.updateMany({ where: { publisherId: fromId }, data: target });
  // Promos link the registry by id (promos.publisher_ref_id): they follow the survivor.
  const promos = await tx.promo.updateMany({ where: { publisherRefId: fromId }, data: { publisherRefId: intoId } });
  await tx.ispyAdvertiser.updateMany({ where: { publisherId: fromId }, data: target });
  await tx.ispyPromoSighting.updateMany({ where: { publisherId: fromId }, data: target });
  await tx.ispyTypeCorrection.updateMany({ where: { publisherId: fromId }, data: target });
  await tx.ispyPublisher.updateMany({ where: { parentId: fromId }, data: { parentId: intoId } });
  const emails = await tx.ispyEmail.updateMany({ where: { publisherId: fromId }, data: target });
  await tx.mailingSend.updateMany({ where: { publisherId: fromId }, data: { publisherId: intoId } });
  await tx.mailingOffer.updateMany({ where: { itemPublisherId: fromId }, data: { itemPublisherId: intoId } });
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
  return { publications: pubs.count, emails: emails.count, promos: promos.count, gurus: gurus.count };
}

export type PublisherMergePlan = {
  from: { id: string; name: string; aliases: string[] };
  into: { id: string; name: string; aliases: string[] };
  aliasesAdded: string[];
  brands: { moved: number; foldedIntoSameName: number; names: string[] };
  publications: number;
  lists: number;
  gurus: number;
  promos: number;
  emails: number;
  inboxes: number;
  childPublishers: number;
};

/** What mergePublishers would move (read-only): the dry run of the console merge and the MCP tool. */
export async function planPublisherMerge(fromId: string, intoId: string): Promise<PublisherMergePlan | { error: string }> {
  if (fromId === intoId) return { error: "Pick a different publisher to merge into." };
  return ispyDb(async (tx) => {
    const [from, into] = await Promise.all([tx.ispyPublisher.findUnique({ where: { id: fromId } }), tx.ispyPublisher.findUnique({ where: { id: intoId } })]);
    if (!from || from.deletedAt || !into || into.deletedAt) return { error: "One of those publishers no longer exists." };
    const refusal = await (await import("../publications/merge-records")).mergeRefusal(tx, "publisher", fromId, intoId);
    if (refusal) return { error: refusal };
    const intoBrands = await tx.ispyBrand.findMany({ where: { publisherId: intoId, deletedAt: null }, select: { name: true, linkedBrandId: true } });
    const fromBrands = await tx.ispyBrand.findMany({ where: { publisherId: fromId, deletedAt: null }, select: { name: true, linkedBrandId: true } });
    const folded = fromBrands.filter((b) => intoBrands.some((x) => (b.linkedBrandId && x.linkedBrandId === b.linkedBrandId) || canonListName(x.name) === canonListName(b.name)));
    const where = { publisherId: fromId };
    const [publications, lists, gurus, promos, emails, inboxes, childPublishers] = await Promise.all([
      tx.ispyPublication.count({ where: { ...where, deletedAt: null } }),
      tx.ispyList.count({ where: { ...where, deletedAt: null } }),
      tx.ispyGuru.count({ where }),
      // draft-promos: counts every promo the registry change touches, drafts included (they move too)
      tx.promo.count({ where: { publisherRefId: fromId } }),
      tx.ispyEmail.count({ where }),
      tx.ispyInbox.count({ where }),
      tx.ispyPublisher.count({ where: { parentId: fromId, deletedAt: null } }),
    ]);
    const lower = new Set([into.name, ...into.aliases].map((a) => a.trim().toLowerCase()));
    const aliasesAdded = uniq([from.name, ...from.aliases]).filter((a) => !lower.has(a.toLowerCase()));
    return {
      from: { id: from.id, name: from.name, aliases: from.aliases },
      into: { id: into.id, name: into.name, aliases: into.aliases },
      aliasesAdded,
      brands: { moved: fromBrands.length - folded.length, foldedIntoSameName: folded.length, names: fromBrands.map((b) => b.name) },
      publications, lists, gurus, promos, emails, inboxes, childPublishers,
    };
  });
}

async function publicationMail(tx: IspyTx, ids: readonly string[]): Promise<Map<string, number>> {
  if (!ids.length) return new Map();
  const rows = await tx.ispyEmail.groupBy({ by: ["publicationId"], where: { publicationId: { in: [...ids] } }, _count: { _all: true } });
  return new Map(rows.map((r) => [r.publicationId!, r._count._all]));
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




/** Move a publication, with its lists, inboxes, rules, candidates and mail, under another publisher. */
export async function movePublicationTo(tx: IspyTx, publicationId: string, publisherId: string): Promise<void> {
  const target = { publisherId };
  const pub = await tx.ispyPublication.findUnique({ where: { id: publicationId }, select: { brand: { select: { publisherId: true } } } });
  // A brand belongs to one publisher: a publication moving elsewhere leaves it.
  await tx.ispyPublication.update({ where: { id: publicationId }, data: { ...target, ...(pub?.brand && pub.brand.publisherId !== publisherId ? { brandId: null } : {}) } });
  await tx.ispyList.updateMany({ where: { publicationId }, data: target });
  await tx.ispyInbox.updateMany({ where: { publicationId }, data: target });
  await tx.ispyRoutingRule.updateMany({ where: { publicationId }, data: target });
  await tx.ispyListCandidate.updateMany({ where: { publicationId }, data: target });
  await markCopiesStale(tx, { publicationId });
  await tx.ispyEmail.updateMany({ where: { publicationId }, data: target });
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

/**
 * Staff merge: fold publication `fromId` into `intoId` (the one to keep). Its lists, mail,
 * inboxes, rules and gurus move across; its unused publication inbox is deleted.
 */
export async function mergePublications(fromId: string, intoId: string, actorId: string | null): Promise<{ ok: true; inboxesDeleted: number; notes: string[] } | { error: string }> {
  if (fromId === intoId) return { error: "Pick a different publication to merge into." };
  const done = await ispyDb(async (tx) => {
    const select = { deletedAt: true, name: true, publisher: { select: { feed: true } } };
    const [from, into] = await Promise.all([tx.ispyPublication.findUnique({ where: { id: fromId }, select }), tx.ispyPublication.findUnique({ where: { id: intoId }, select })]);
    if (!from || from.deletedAt || !into || into.deletedAt) return { error: "One of those publications no longer exists." } as const;
    if (from.publisher.feed !== into.publisher.feed) return { error: FEED_REFUSAL } as const;
    // The merge popup's rules on the live rows: never two Publication Setup records, organizations or PubCommand brands.
    const refusal = await (await import("../publications/merge-records")).mergeRefusal(tx, "publication", fromId, intoId);
    if (refusal) return { error: refusal } as const;
    const moved = await mergePublicationInto(tx, fromId, intoId);
    return { ok: true, fromName: from.name, intoName: into.name, copyIdeas: moved.copyIdeas, copyPlatforms: moved.copyPlatforms } as const;
  }, { timeout: 120_000 });
  if (done.error !== undefined) return { error: done.error };
  // The merged record is the target, the keeper in `into` (as the merge popup audits).
  await appendPlatformAudit({ actorId, action: "ispy.publication.merged", targetType: "ispy_publication", targetId: fromId, metadata: { into: intoId, intoName: done.intoName, fromName: done.fromName, why: "staff", moved: { copyIdeas: done.copyIdeas, copyPlatforms: done.copyPlatforms } } }).catch((error: unknown) =>
    console.error("[ispy] merge audit failed", fromId, error),
  );
  // The survivor may now hold the Publication Setup link: fill what is missing on either side (names are never overwritten here).
  // Its warnings (a clashing code, a name that differs) are shown in the merge notice.
  const synced = await pushRegistryToSetup(intoId, actorId, "fill");
  const notes = warningText(synced.warnings);
  if (synced.pair?.nameMismatch) notes.push(`Its name differs from the Publication Setup record ("${synced.pair.nameMismatch.calendarName}"); neither was renamed.`);
  const inboxes = await deleteDuplicateInboxes().catch(() => ({ deleted: 0, kept: 0 }));
  return { ok: true, inboxesDeleted: inboxes.deleted, notes };
}

/**
 * Staff merge of two publishers (the survivor keeps its mail history and gains everything): the loser is soft-deleted,
 * its name becomes an alias of the survivor, and its brands, publications, lists, gurus and promos
 * (promos.publisher_ref_id) move across. Audited; the registry cache is cleared. The caller schedules Brain notes.
 */
export async function mergePublishers(
  fromId: string,
  intoId: string,
  actorId: string | null,
  audit: { why?: string; reason?: string; agent?: string } = {},
): Promise<{ ok: true; inboxesDeleted: number; moved: { publications: number; emails: number; promos: number; gurus: number } } | { error: string }> {
  if (fromId === intoId) return { error: "Pick a different publisher to merge into." };
  const done = await ispyDb(async (tx) => {
    const select = { deletedAt: true, name: true, feed: true };
    const [from, into] = await Promise.all([tx.ispyPublisher.findUnique({ where: { id: fromId }, select }), tx.ispyPublisher.findUnique({ where: { id: intoId }, select })]);
    if (!from || from.deletedAt || !into || into.deletedAt) return { error: "One of those publishers no longer exists." } as const;
    if (from.feed !== into.feed) return { error: FEED_REFUSAL } as const;
    // The merge popup's rules on the live rows: never two organizations, a linked publisher is the keeper, no group into a publisher.
    const refusal = await (await import("../publications/merge-records")).mergeRefusal(tx, "publisher", fromId, intoId);
    if (refusal) return { error: refusal } as const;
    const moved = await mergePublisherInto(tx, fromId, intoId);
    return { ok: true, moved, fromName: from.name, intoName: into.name } as const;
  }, { timeout: 120_000 });
  if (done.error !== undefined) return { error: done.error };
  clearRegistryCache();
  // The merged record is the target, the keeper in `into` (as the merge popup audits).
  await appendPlatformAudit({
    actorId, action: "ispy.publisher.merged", targetType: "ispy_publisher", targetId: fromId,
    metadata: { into: intoId, intoName: done.intoName, fromName: done.fromName, why: audit.why ?? "staff", ...(audit.reason ? { reason: audit.reason } : {}), ...(audit.agent ? { agent: audit.agent } : {}), moved: done.moved },
  }).catch((error: unknown) => console.error("[ispy] merge audit failed", fromId, error));
  const inboxes = await deleteDuplicateInboxes().catch(() => ({ deleted: 0, kept: 0 }));
  return { ok: true, inboxesDeleted: inboxes.deleted, moved: done.moved };
}

/** What removing a publication changed (for the audit and Undo). */
export type PublicationRemoval = {
  name: string;
  /** Promos whose publication link cleared, with their registry_link_source before. */
  promos: { id: string; organizationId: string; src: string | null }[];
  /** Inboxes retired, with their status before (unused ones are then deleted by deleteDuplicateInboxes). */
  inboxes: { id: string; status: string; note: string | null }[];
  /** Big ideas and copy platforms whose publication link cleared (Undo puts it back). */
  copyIdeas: string[];
  copyPlatforms: string[];
  /** Calendar events and repeating series whose publication link cleared (Undo puts it back). */
  calendarEvents: string[];
  calendarSeries: string[];
};

/**
 * Remove a publication (the ONE removal, used by Manage's Remove and by the directories' bulk remove,
 * features/publications/bulk.ts): soft delete (it keeps its Publication Setup link so set-up does not re-add it), its
 * promos keep their row but lose the publication link and their registry_link_source (so the link job matches them
 * again and lists them under Unlinked promo fields), and its inboxes are retired (ones that never received mail are
 * marked for deleteDuplicateInboxes, which the caller runs after the transaction). Null when it is already removed.
 */
export async function removePublicationInTx(tx: IspyTx, id: string): Promise<PublicationRemoval | null> {
  const row = await tx.ispyPublication.findFirst({ where: { id, deletedAt: null }, select: { name: true } });
  if (!row) return null;
  // draft-promos: registry upkeep: a draft promo's links must follow the registry change too
  const promos = await tx.promo.findMany({ where: { publicationRefId: id }, select: { id: true, organizationId: true, registryLinkSource: true } });
  if (promos.length) await tx.promo.updateMany({ where: { publicationRefId: id }, data: { publicationRefId: null, registryLinkSource: null } });
  // Big ideas and copy platforms never keep a removed publication: their link clears (Undo restores it).
  const [copyIdeas, copyPlatforms] = await Promise.all([
    tx.copyIdea.findMany({ where: { publicationId: id }, select: { id: true } }),
    tx.copyPlatform.findMany({ where: { publicationId: id }, select: { id: true } }),
  ]);
  if (copyIdeas.length) await tx.copyIdea.updateMany({ where: { publicationId: id }, data: { publicationId: null } });
  if (copyPlatforms.length) await tx.copyPlatform.updateMany({ where: { publicationId: id }, data: { publicationId: null } });
  // Calendar events and repeating series never keep a removed publication either (Undo restores it).
  const calendarEvents = await tx.calendarEvent.findMany({ where: { publicationId: id }, select: { id: true } });
  if (calendarEvents.length) await tx.calendarEvent.updateMany({ where: { publicationId: id }, data: { publicationId: null } });
  const calendarSeries = await tx.$queryRaw<{ id: string }[]>`UPDATE calendar_series SET profile = profile - 'publicationId' WHERE profile->>'publicationId' = ${id} RETURNING id::text AS id`;
  await tx.ispyPublication.update({ where: { id }, data: { deletedAt: new Date() } });
  const inboxes = await tx.ispyInbox.findMany({ where: { publicationId: id, status: { not: "RETIRED" } }, select: { id: true, status: true, statusNote: true, lastMessageAt: true } });
  const withMail = await inboxesWithMail(tx, inboxes.map((i) => i.id));
  for (const inbox of inboxes) {
    const empty = !withMail.has(inbox.id) && !inbox.lastMessageAt;
    await tx.ispyInbox.update({ where: { id: inbox.id }, data: { status: "RETIRED", statusNote: empty ? `${DUPLICATE_NOTE} a removed publication: never received mail.` : "Retired with its publication." } });
  }
  return {
    name: row.name,
    promos: promos.map((p) => ({ id: p.id, organizationId: p.organizationId, src: p.registryLinkSource })),
    inboxes: inboxes.map((i) => ({ id: i.id, status: i.status, note: i.statusNote })),
    copyIdeas: copyIdeas.map((r) => r.id),
    copyPlatforms: copyPlatforms.map((r) => r.id),
    calendarEvents: calendarEvents.map((r) => r.id),
    calendarSeries: calendarSeries.map((r) => r.id),
  };
}

/** removePublicationInTx in its own transaction, then the unused inboxes are deleted. */
export async function removePublication(id: string): Promise<{ inboxesDeleted: number }> {
  await ispyDb((tx) => removePublicationInTx(tx, id));
  const inboxes = await deleteDuplicateInboxes().catch(() => ({ deleted: 0, kept: 0 }));
  return { inboxesDeleted: inboxes.deleted };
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
    // The list joins `into` and carries into's Publication Setup record and codes.
    const record = into.linkedCalendarPublicationId ? await tx.calendarPublication.findUnique({ where: { id: into.linkedCalendarPublicationId }, select: { code: true } }) : null;
    const target = { publicationId: intoId, publisherId: into.publisherId };
    const twin = (await tx.ispyList.findMany({ where: { publicationId: intoId, deletedAt: null }, select: { id: true, name: true } })).find((l) => canonListName(l.name) === canonListName(from.name));
    const list = twin ?? (await tx.ispyList.create({ data: { ...target, name: from.name.slice(0, 200), category: "FREE_EDITORIAL", linkedCalendarPublicationId: into.linkedCalendarPublicationId, editorialPubCode: record?.code ?? null }, select: { id: true } }));
    // Its own mail (not on one of its lists) and its publication inbox now belong to the list.
    await tx.ispyEmail.updateMany({ where: { publicationId: fromId, listId: null }, data: { ...target, listId: list.id } });
    await tx.ispyInbox.updateMany({ where: { publicationId: fromId, level: "PUBLICATION", status: { not: "RETIRED" } }, data: { ...target, level: "LIST", listId: list.id } });
    // Its other lists move across and take into's record (placeListUnder), then the rest merges.
    for (const l of await tx.ispyList.findMany({ where: { publicationId: fromId, deletedAt: null }, select: { id: true } })) await placeListUnder(tx, l.id, intoId);
    await tx.ispyPublication.update({ where: { id: fromId }, data: { linkedCalendarPublicationId: null } });
    const moved = await mergePublicationInto(tx, fromId, intoId);
    // The removed publication keeps its own record, so set-up and the sweep never add it back.
    if (recordId) await tx.ispyPublication.update({ where: { id: fromId }, data: { linkedCalendarPublicationId: recordId } });
    return { ok: true as const, moved: { copyIdeas: moved.copyIdeas, copyPlatforms: moved.copyPlatforms } };
  }, { timeout: 120_000 });
  if ("error" in done && done.error) return { error: done.error };
  await appendPlatformAudit({ actorId, action: "ispy.publication.made_list", targetType: "ispy_publication", targetId: fromId, metadata: { intoId, ...("moved" in done ? { moved: done.moved } : {}) } });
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

/**
 * A "publisher" that is really a brand of another (Monument Traders Alliance → a brand of The
 * Oxford Group): it becomes a brand there with its name (one that publisher already has with
 * that name or PubCommand brand is used), its publications join that brand, and everything else
 * it had (lists, mail, inboxes, rules, gurus, sender domains) moves to the publisher.
 */
export async function foldPublisherIntoBrand(tx: IspyTx, fromId: string, intoId: string): Promise<string | null> {
  if (fromId === intoId) return null;
  const from = await tx.ispyPublisher.findUnique({ where: { id: fromId }, select: { name: true, deletedAt: true } });
  if (!from || from.deletedAt) return null;
  const ownBrands = await tx.ispyBrand.findMany({ where: { publisherId: fromId, deletedAt: null }, select: { id: true, name: true, aliases: true, linkedBrandId: true } });
  const pubcommandBrand = ownBrands.length === 1 ? ownBrands[0]!.linkedBrandId : null;
  const existing = (await tx.ispyBrand.findMany({ where: { publisherId: intoId, deletedAt: null }, select: { id: true, name: true, linkedBrandId: true } })).find((b) => (pubcommandBrand && b.linkedBrandId === pubcommandBrand) || canonListName(b.name) === canonListName(from.name));
  // One brand record: a single linked brand moves across as itself (it keeps its id, its organization brand's), never
  // a second row linked to the same organization brand.
  const single = !existing && pubcommandBrand ? ownBrands[0]! : null;
  if (single) await tx.ispyBrand.update({ where: { id: single.id }, data: { publisherId: intoId, name: from.name } });
  const brandId = existing?.id ?? single?.id ?? (await tx.ispyBrand.create({ data: { publisherId: intoId, name: from.name, linkedBrandId: pubcommandBrand }, select: { id: true } })).id;
  await tx.ispyPublication.updateMany({ where: { publisherId: fromId }, data: { brandId } });
  // The folded publisher's own brands' names stay findable as aliases of the brand they became (text naming them links).
  const target = await tx.ispyBrand.findUniqueOrThrow({ where: { id: brandId }, select: { name: true, aliases: true } });
  const extra = ownBrands.flatMap((b) => [b.name, ...b.aliases]).filter((n) => canonListName(n) !== canonListName(target.name));
  const aliases = [...new Map([...target.aliases, ...extra].map((n) => [canonListName(n), n])).values()];
  if (aliases.length !== target.aliases.length) await tx.ispyBrand.update({ where: { id: brandId }, data: { aliases } });
  await tx.ispyBrand.updateMany({ where: { publisherId: fromId, deletedAt: null }, data: { deletedAt: new Date() } });
  await mergePublisherInto(tx, fromId, intoId);
  return brandId;
}

// ── Merging brands, gurus and lists (console → Publications and iSpy → Lists: "Merge N…") ─────────────────────────
// The in-transaction merges below fold one record (`fromId`, the duplicate) into another (`intoId`, the keeper).
// Never a hard delete: the duplicate is soft-deleted (brand, list) or ignored (guru), so it can be recovered by hand.
// The caller checks the rules (features/publications/merge-records.ts), audits and schedules the Brain notes.

/** Names of the duplicate that the keeper does not already go by (its name and aliases), for the keeper's aliases. */
export function aliasesToAdd(into: { name: string; aliases: readonly string[] }, from: { name: string; aliases: readonly string[] }): string[] {
  const have = new Set([into.name, ...into.aliases].map((a) => a.trim().toLowerCase()));
  return uniq([from.name, ...from.aliases]).filter((a) => !have.has(a.toLowerCase()));
}

/**
 * A brand into another of the same publisher: its publications (and with them their lists) join the keeper, the
 * duplicate's name and aliases become the keeper's aliases, the keeper keeps its PubCommand brand link (or takes the
 * duplicate's when it has none), and the duplicate is soft-deleted.
 */
export async function mergeBrandInto(tx: IspyTx, fromId: string, intoId: string): Promise<{ publications: number; aliasesAdded: string[] }> {
  if (fromId === intoId) return { publications: 0, aliasesAdded: [] };
  const [from, into] = await Promise.all([tx.ispyBrand.findUnique({ where: { id: fromId } }), tx.ispyBrand.findUnique({ where: { id: intoId } })]);
  if (!from || !into) return { publications: 0, aliasesAdded: [] };
  const added = aliasesToAdd(into, from);
  await tx.ispyBrand.update({ where: { id: fromId }, data: { deletedAt: new Date() } });
  await tx.ispyBrand.update({ where: { id: intoId }, data: { aliases: [...into.aliases, ...added], linkedBrandId: into.linkedBrandId ?? from.linkedBrandId } });
  const pubs = await tx.ispyPublication.updateMany({ where: { brandId: fromId }, data: { brandId: intoId } });
  await linkBrandPublications(tx, intoId);
  return { publications: pubs.count, aliasesAdded: added };
}

/**
 * After a brand fold: the keeper brand's publications take its PubCommand brand link and that brand's organization
 * (as a brand save does), so a publication never keeps the link of a brand it no longer belongs to. A keeper with no
 * PubCommand brand changes nothing.
 */
export async function linkBrandPublications(tx: IspyTx, brandId: string): Promise<number> {
  const brand = await tx.ispyBrand.findUnique({ where: { id: brandId }, select: { linkedBrandId: true } });
  if (!brand?.linkedBrandId) return 0;
  const pc = await tx.brand.findUnique({ where: { id: brand.linkedBrandId }, select: { organizationId: true } });
  return (await tx.ispyPublication.updateMany({ where: { brandId }, data: { linkedBrandId: brand.linkedBrandId, linkedOrganizationId: pc?.organizationId ?? null } })).count;
}

const ROLE_RANK: Record<string, number> = { editor: 2, contributor: 1 };

/**
 * A guru into another of the same feed: publication links move (when both have one, the higher role wins: editor over
 * contributor), list links and promo links move (a link the keeper has already is kept as it is), Publication Setup
 * editors linked to the duplicate link to the keeper, the duplicate's name and aliases become the keeper's aliases, the
 * keeper keeps its publisher (or takes the duplicate's when it has none), and the duplicate is ignored.
 */
export async function mergeGuruInto(
  tx: IspyTx,
  fromId: string,
  intoId: string,
): Promise<{ publications: number; lists: number; promos: number; editors: number; copyPlatforms: number; calendarEvents: number; calendarIssues: number; aliasesAdded: string[]; publisherTaken: boolean }> {
  const none = { publications: 0, lists: 0, promos: 0, editors: 0, copyPlatforms: 0, calendarEvents: 0, calendarIssues: 0, aliasesAdded: [] as string[], publisherTaken: false };
  if (fromId === intoId) return none;
  const [from, into] = await Promise.all([tx.ispyGuru.findUnique({ where: { id: fromId } }), tx.ispyGuru.findUnique({ where: { id: intoId } })]);
  if (!from || !into) return none;
  const added = aliasesToAdd(into, from);
  const publisherTaken = !into.publisherId && !!from.publisherId;
  await tx.ispyGuru.update({ where: { id: fromId }, data: { isIgnored: true } });
  await tx.ispyGuru.update({
    where: { id: intoId },
    data: {
      aliases: [...into.aliases, ...added],
      ...(publisherTaken ? { publisherId: from.publisherId, publisherSource: from.publisherSource } : {}),
      notes: into.notes ?? from.notes,
      // The duplicate's hand-set extras are kept: primary gurus united (never naming the keeper or the duplicate), the
      // flag OR-ed. secondary_publisher_ids is a leftover column: neither read nor written (one publisher per guru).
      primaryGuruIds: uniq([...into.primaryGuruIds, ...from.primaryGuruIds]).filter((x) => x !== intoId && x !== fromId),
      isSecondaryVoice: into.isSecondaryVoice || from.isSecondaryVoice,
    },
  });
  let publications = 0;
  for (const link of await tx.ispyGuruPublication.findMany({ where: { guruId: fromId } })) {
    const key = { guruId: intoId, publicationId: link.publicationId };
    const has = await tx.ispyGuruPublication.findUnique({ where: { guruId_publicationId: key } });
    if (!has) await tx.ispyGuruPublication.create({ data: { ...key, role: link.role, source: link.source } });
    else if ((ROLE_RANK[link.role] ?? 0) > (ROLE_RANK[has.role] ?? 0)) await tx.ispyGuruPublication.update({ where: { guruId_publicationId: key }, data: { role: link.role, source: link.source } });
    await tx.ispyGuruPublication.delete({ where: { guruId_publicationId: { guruId: fromId, publicationId: link.publicationId } } });
    publications++;
  }
  let lists = 0;
  for (const link of await tx.ispyGuruList.findMany({ where: { guruId: fromId } })) {
    const has = await tx.ispyGuruList.findUnique({ where: { guruId_listId: { guruId: intoId, listId: link.listId } } });
    if (!has) await tx.ispyGuruList.create({ data: { ...link, guruId: intoId } });
    await tx.ispyGuruList.delete({ where: { guruId_listId: { guruId: fromId, listId: link.listId } } });
    lists++;
  }
  // Copy platforms naming the duplicate name the keeper (primary key platform + guru: a platform naming both keeps one).
  const platformLinks = await tx.copyPlatformGuru.findMany({ where: { guruId: fromId }, select: { organizationId: true, platformId: true } });
  if (platformLinks.length) {
    await tx.copyPlatformGuru.deleteMany({ where: { guruId: fromId } });
    await tx.copyPlatformGuru.createMany({ data: platformLinks.map((l) => ({ ...l, guruId: intoId })), skipDuplicates: true });
  }
  // Calendar events hosted by the duplicate are hosted by the keeper (an event naming both keeps one); issues by it too.
  const eventLinks = await tx.calendarEventGuru.findMany({ where: { guruId: fromId }, select: { organizationId: true, eventId: true, sortOrder: true } });
  if (eventLinks.length) {
    await tx.calendarEventGuru.deleteMany({ where: { guruId: fromId } });
    await tx.calendarEventGuru.createMany({ data: eventLinks.map((l) => ({ ...l, guruId: intoId })), skipDuplicates: true });
  }
  await markSystemWrite(tx);
  const calendarIssues = (await tx.calendarIssue.updateMany({ where: { guruId: fromId }, data: { guruId: intoId } })).count;
  const promoLinks = await tx.promoGuru.findMany({ where: { guruId: fromId }, select: { organizationId: true, promoId: true, role: true, source: true } });
  if (promoLinks.length) {
    await tx.promoGuru.createMany({ data: promoLinks.map((l) => ({ ...l, guruId: intoId })), skipDuplicates: true });
    await tx.promoGuru.deleteMany({ where: { guruId: fromId } });
  }
  const editors = await tx.pubEditor.updateMany({ where: { ispyGuruId: fromId }, data: { ispyGuruId: intoId } });
  // Gurus that named the duplicate as their primary voice name the keeper.
  for (const g of await tx.ispyGuru.findMany({ where: { primaryGuruIds: { has: fromId } }, select: { id: true, primaryGuruIds: true } })) {
    await tx.ispyGuru.update({ where: { id: g.id }, data: { primaryGuruIds: uniq(g.primaryGuruIds.map((x) => (x === fromId ? intoId : x))).filter((x) => x !== g.id) } });
  }
  return { publications, lists, promos: promoLinks.length, editors: editors.count, copyPlatforms: platformLinks.length, calendarEvents: eventLinks.length, calendarIssues, aliasesAdded: added, publisherTaken };
}

/**
 * A list into another: every reference moves to the keeper (emails, inboxes, routing rules, guru links, list
 * candidates' results, promo sightings and type fixes), with the keeper's publication and publisher; the keeper fills
 * its missing Publication Setup link and pub codes from the duplicate, the duplicate's name and synonyms become the
 * keeper's synonyms, and the duplicate is soft-deleted.
 */
export async function mergeListInto(
  tx: IspyTx,
  fromId: string,
  intoId: string,
): Promise<{ emails: number; inboxes: number; rules: number; sightings: number; gurus: number; synonymsAdded: string[] }> {
  const none = { emails: 0, inboxes: 0, rules: 0, sightings: 0, gurus: 0, synonymsAdded: [] as string[] };
  if (fromId === intoId) return none;
  const [from, into] = await Promise.all([tx.ispyList.findUnique({ where: { id: fromId } }), tx.ispyList.findUnique({ where: { id: intoId } })]);
  if (!from || !into) return none;
  const added = aliasesToAdd({ name: into.name, aliases: into.synonyms }, { name: from.name, aliases: from.synonyms });
  await tx.ispyList.update({ where: { id: fromId }, data: { deletedAt: new Date() } });
  await tx.ispyList.update({
    where: { id: intoId },
    data: {
      synonyms: [...into.synonyms, ...added],
      linkedCalendarPublicationId: into.linkedCalendarPublicationId ?? from.linkedCalendarPublicationId,
      editorialPubCode: into.editorialPubCode ?? from.editorialPubCode,
      dedicatedPubCode: into.dedicatedPubCode ?? from.dedicatedPubCode,
      notes: into.notes ?? from.notes,
    },
  });
  const target = { listId: intoId, publisherId: into.publisherId, publicationId: into.publicationId };
  // Mail that changes publication: its copies' Brain notes are rewritten.
  if (from.publicationId !== into.publicationId) await markCopiesStale(tx, { listId: fromId });
  const emails = await tx.ispyEmail.updateMany({ where: { listId: fromId }, data: target });
  await tx.mailingSend.updateMany({ where: { listId: fromId }, data: { listId: intoId, publicationId: into.publicationId } });
  // Calendar issues mailing to the duplicate mail to the keeper.
  await markSystemWrite(tx);
  await tx.calendarIssue.updateMany({ where: { listId: fromId }, data: { listId: intoId } });
  const inboxes = await tx.ispyInbox.updateMany({ where: { listId: fromId }, data: target });
  const rules = await tx.ispyRoutingRule.updateMany({ where: { listId: fromId }, data: target });
  await tx.ispyListCandidate.updateMany({ where: { resultListId: fromId }, data: { resultListId: intoId } });
  const sightings = await tx.ispyPromoSighting.updateMany({ where: { listId: fromId }, data: { listId: intoId, publisherId: into.publisherId } });
  await tx.ispyTypeCorrection.updateMany({ where: { listId: fromId }, data: { listId: intoId, publisherId: into.publisherId } });
  let gurus = 0;
  for (const link of await tx.ispyGuruList.findMany({ where: { listId: fromId } })) {
    const key = { guruId: link.guruId, listId: intoId };
    const has = await tx.ispyGuruList.findUnique({ where: { guruId_listId: key } });
    if (!has) await tx.ispyGuruList.create({ data: { ...link, listId: intoId } });
    else if (link.isPrimary && !has.isPrimary) await tx.ispyGuruList.update({ where: { guruId_listId: key }, data: { isPrimary: true } });
    await tx.ispyGuruList.delete({ where: { guruId_listId: { guruId: link.guruId, listId: fromId } } });
    gurus++;
  }
  return { emails: emails.count, inboxes: inboxes.count, rules: rules.count, sightings: sightings.count, gurus, synonymsAdded: added };
}
