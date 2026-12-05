import { randomUUID } from "node:crypto";
import { appendOrgAudit, appendPlatformAudit, type Prisma } from "@pubcommand/db";
import { after } from "next/server";
import { ispyDb, type IspyTx } from "../ispy/db";
import { deleteDuplicateInboxes, removePublicationInTx } from "../ispy/merge";
import { clearRegistryCache, normalizeName, refreshPromoTypes, runLinkRegistry } from "../promo-model/registry-links";
import { scheduleRecordNotes } from "./brain-notes";
import { clearRecordDirectoryCache } from "./records";
import { markSystemWrite } from "../calendar/system-write";

/**
 * Removing registry records: one record (Manage's Remove publication) or many (console → Publications → Publishers,
 * Brands, Publications, Gurus: tick rows, "Remove N selected"). Never a hard delete of a record and never a cascade:
 *
 * - a publication: removePublicationInTx (features/ispy/merge.ts), the one removal Manage uses too: soft delete,
 *   inboxes retired (unused ones deleted afterwards by deleteDuplicateInboxes);
 * - a guru is ignored (`is_ignored`): it leaves the directories, pickers, matching and the Brain;
 * - a brand is soft-deleted; its publications stay, without a brand;
 * - a publisher is soft-deleted only when it has nothing live under it (brands, publications, lists, gurus, child
 *   publishers) and is not linked to a PubCommand organization; otherwise it is skipped with the reason.
 *
 * Promos linked to a removed record keep their row, but the link clears (`publication_ref_id` / `publisher_ref_id`
 * null, the `promo_gurus` row removed) and so does `registry_link_source`, so the link job (run on those promos after
 * the response) matches their text again: another record may fit, otherwise they are listed under Unlinked promo
 * fields. Every removed record is audited on the platform (`ispy.<kind>.removed`, with the batch id and the undo
 * data), each promo whose link cleared on its organization (bounded), the caches are cleared, and the Brain notes of
 * the first NOTE_LIMIT records are rewritten right after (the nightly `publications.brain-sync` does the rest).
 *
 * A removal whose undo data would be incomplete (more than MAX_PROMOS_PER_RECORD linked promos on one record, or
 * MAX_PROMOS_PER_BATCH in all) is refused up front: remove fewer at a time.
 *
 * Undo (the link in the success notice) restores the same ids from the batch's audits: un-delete / un-ignore, the
 * cleared links (and their registry_link_source) put back where still empty, retired inboxes reopened. A record whose
 * name or pub code is now taken by a live record (a new one was added meanwhile) is skipped with the reason, so Undo
 * never makes a duplicate or a code clash. Only the person who removed them, within UNDO_HOURS, once. Audited as
 * `ispy.<kind>.restored`.
 */

export const BULK_KINDS = ["publisher", "brand", "publication", "guru"] as const;
export type BulkKind = (typeof BULK_KINDS)[number];
export const isBulkKind = (v: unknown): v is BulkKind => BULK_KINDS.includes(v as BulkKind);

/** At most this many records per bulk remove. */
export const MAX_BULK = 500;
/** Undo works this long after the removal. */
export const UNDO_HOURS = 12;
/** Linked promos one record may have for its removal to be undoable in full. */
export const MAX_PROMOS_PER_RECORD = 2000;
/** Linked promos one batch may clear. */
export const MAX_PROMOS_PER_BATCH = 5000;
/** Brain notes rewritten right away; the nightly job does the rest. */
const NOTE_LIMIT = 40;
/** Promos audited on their organization per batch. */
const PROMO_AUDIT_LIMIT = 500;

const TARGET: Record<BulkKind, string> = { publisher: "ispy_publisher", brand: "ispy_brand", publication: "ispy_publication", guru: "ispy_guru" };
const removedAction = (kind: BulkKind) => `ispy.${kind}.removed`;
const restoredAction = (kind: BulkKind) => `ispy.${kind}.restored`;

/** What undo needs to put back, stored in the record's removal audit. */
type UndoData = {
  /** Promos whose publication link cleared (publication) / publisher link cleared with their publication (publisher), and their registry_link_source before. */
  promos?: { id: string; pub?: string | null; src?: string | null }[];
  /** promo_gurus rows removed (guru), with the promo's registry_link_source before. */
  promoGurus?: { p: string; o: string; s: string; src?: string | null }[];
  /** Inboxes retired (publication), with their status before. */
  inboxes?: { id: string; status: string; note: string | null }[];
  /** copy_platform_gurus rows removed (guru): platform id and organization. */
  platformGurus?: { p: string; o: string }[];
  /** Big ideas and copy platforms whose publication link cleared (publication). */
  copyIdeas?: string[];
  copyPlatforms?: string[];
  /** Calendar events and repeating series whose publication link cleared (publication). */
  calendarEvents?: string[];
  calendarSeries?: string[];
  /** calendar_event_gurus rows removed (guru): event id, organization, position. */
  eventGurus?: { e: string; o: string; s: number }[];
  /** Calendar issues whose guru link cleared (guru), with their typed writer then (Undo restores only while it is unchanged). */
  calendarIssues?: { i: string; w: string | null }[];
  /** Publications that lost this brand (brand). */
  publications?: string[];
  /** Publication Setup editors that lost their link to this guru (guru): editor id and organization. */
  editors?: { id: string; o: string }[];
};

type Removed = { id: string; name: string; undo: UndoData; promos: { id: string; organizationId: string }[] };

export type BulkRemoveResult = {
  batch: string;
  kind: BulkKind;
  removed: { id: string; name: string }[];
  skipped: { id: string; name: string; reason: string }[];
  promosUnlinked: number;
  /** Unused inboxes of removed publications that were deleted. */
  inboxesDeleted: number;
  /** Set when nothing was done because Undo could not have been complete. */
  refused?: string;
};

const ALREADY = "already removed";

async function removePublicationRow(tx: IspyTx, id: string, actorId: string): Promise<Removed | string> {
  const done = await removePublicationInTx(tx, id);
  if (!done) return ALREADY;
  if (done.promos.length) await refreshPromoTypes(tx, done.promos.map((p) => p.id), actorId);
  return {
    id,
    name: done.name,
    promos: done.promos,
    undo: {
      promos: done.promos.map((p) => ({ id: p.id, src: p.src })),
      inboxes: done.inboxes,
      ...(done.copyIdeas.length ? { copyIdeas: done.copyIdeas } : {}),
      ...(done.copyPlatforms.length ? { copyPlatforms: done.copyPlatforms } : {}),
      ...(done.calendarEvents.length ? { calendarEvents: done.calendarEvents } : {}),
      ...(done.calendarSeries.length ? { calendarSeries: done.calendarSeries } : {}),
    },
  };
}

async function removeGuruRow(tx: IspyTx, id: string): Promise<Removed | string> {
  const row = await tx.ispyGuru.findFirst({ where: { id, isIgnored: false }, select: { name: true } });
  if (!row) return ALREADY;
  const links = await tx.promoGuru.findMany({ where: { guruId: id }, select: { promoId: true, organizationId: true, source: true, promo: { select: { registryLinkSource: true } } } });
  if (links.length) {
    await tx.promoGuru.deleteMany({ where: { guruId: id } });
    await tx.promo.updateMany({ where: { id: { in: links.map((l) => l.promoId) } }, data: { registryLinkSource: null } });
  }
  // Publication Setup editors that were this guru are no longer linked to a removed record (Undo links them again).
  const editors = await tx.pubEditor.findMany({ where: { ispyGuruId: id }, select: { id: true, organizationId: true } });
  if (editors.length) await tx.pubEditor.updateMany({ where: { id: { in: editors.map((e) => e.id) }, ispyGuruId: id }, data: { ispyGuruId: null } });
  // Copy platforms no longer name a removed guru (Undo names it again).
  const platformGurus = await tx.copyPlatformGuru.findMany({ where: { guruId: id }, select: { platformId: true, organizationId: true } });
  if (platformGurus.length) await tx.copyPlatformGuru.deleteMany({ where: { guruId: id } });
  // Calendar events and issues no longer name a removed guru (Undo names it again).
  const eventGurus = await tx.calendarEventGuru.findMany({ where: { guruId: id }, select: { eventId: true, organizationId: true, sortOrder: true } });
  if (eventGurus.length) await tx.calendarEventGuru.deleteMany({ where: { guruId: id } });
  const calendarIssues = await tx.calendarIssue.findMany({ where: { guruId: id }, select: { id: true, writer: true } });
  if (calendarIssues.length) await markSystemWrite(tx);
  if (calendarIssues.length) await tx.calendarIssue.updateMany({ where: { guruId: id }, data: { guruId: null } });
  await tx.ispyGuru.update({ where: { id }, data: { isIgnored: true } });
  return {
    id,
    name: row.name,
    promos: links.map((l) => ({ id: l.promoId, organizationId: l.organizationId })),
    undo: {
      promoGurus: links.map((l) => ({ p: l.promoId, o: l.organizationId, s: l.source, src: l.promo.registryLinkSource })),
      ...(editors.length ? { editors: editors.map((e) => ({ id: e.id, o: e.organizationId })) } : {}),
      ...(platformGurus.length ? { platformGurus: platformGurus.map((g) => ({ p: g.platformId, o: g.organizationId })) } : {}),
      ...(eventGurus.length ? { eventGurus: eventGurus.map((g) => ({ e: g.eventId, o: g.organizationId, s: g.sortOrder })) } : {}),
      ...(calendarIssues.length ? { calendarIssues: calendarIssues.map((i) => ({ i: i.id, w: i.writer })) } : {}),
    },
  };
}

async function removeBrandRow(tx: IspyTx, id: string): Promise<Removed | string> {
  const row = await tx.ispyBrand.findFirst({ where: { id, deletedAt: null }, select: { name: true, linkedBrandId: true } });
  if (!row) return ALREADY;
  // Linked to an organization's brand: removing it here would only bring it back as a new record (as publishers).
  if (row.linkedBrandId) return "linked to a PubCommand organization's brand: unlink it first";
  const pubs = await tx.ispyPublication.findMany({ where: { brandId: id }, select: { id: true } });
  if (pubs.length) await tx.ispyPublication.updateMany({ where: { brandId: id }, data: { brandId: null } });
  await tx.ispyBrand.update({ where: { id }, data: { deletedAt: new Date() } });
  return { id, name: row.name, promos: [], undo: { publications: pubs.map((p) => p.id) } };
}

/** Why a publisher cannot be removed (live records under it), or null. */
async function publisherBlocker(tx: IspyTx, id: string): Promise<string | null> {
  const [brands, publications, lists, gurus, children] = await Promise.all([
    tx.ispyBrand.count({ where: { publisherId: id, deletedAt: null } }),
    tx.ispyPublication.count({ where: { publisherId: id, deletedAt: null } }),
    tx.ispyList.count({ where: { publisherId: id, deletedAt: null } }),
    tx.ispyGuru.count({ where: { publisherId: id, isIgnored: false } }),
    tx.ispyPublisher.count({ where: { parentId: id, deletedAt: null } }),
  ]);
  const parts = [
    publications ? `${publications} publication${publications === 1 ? "" : "s"}` : null,
    brands ? `${brands} brand${brands === 1 ? "" : "s"}` : null,
    lists ? `${lists} list${lists === 1 ? "" : "s"}` : null,
    gurus ? `${gurus} guru${gurus === 1 ? "" : "s"}` : null,
    children ? `${children} publisher${children === 1 ? "" : "s"} in its group` : null,
  ].filter(Boolean);
  return parts.length ? `it still has ${parts.join(", ")}: remove or move its publications first` : null;
}

async function removePublisherRow(tx: IspyTx, id: string, actorId: string): Promise<Removed | string> {
  const row = await tx.ispyPublisher.findFirst({ where: { id, deletedAt: null }, select: { name: true, linkedOrganizationId: true } });
  if (!row) return ALREADY;
  // A link to an organization that no longer exists (purged) is no link.
  const linkedOrg = row.linkedOrganizationId ? await tx.organization.findUnique({ where: { id: row.linkedOrganizationId }, select: { id: true } }) : null;
  if (linkedOrg) return "linked to a PubCommand organization: unlink it first (Organizations → the organization → Publisher)";
  const blocked = await publisherBlocker(tx, id);
  if (blocked) return blocked;
  // Nothing live is under it, so a promo's publication (if any) is a removed one of this publisher: it clears too.
  const ownPubs = new Set((await tx.ispyPublication.findMany({ where: { publisherId: id }, select: { id: true } })).map((p) => p.id));
  // draft-promos: registry upkeep: a draft promo's links must follow the registry change too
  const promos = await tx.promo.findMany({ where: { publisherRefId: id }, select: { id: true, organizationId: true, publicationRefId: true, registryLinkSource: true } });
  for (const p of promos) {
    const clearPub = p.publicationRefId && ownPubs.has(p.publicationRefId);
    await tx.promo.update({ where: { id: p.id }, data: { publisherRefId: null, registryLinkSource: null, ...(clearPub ? { publicationRefId: null } : {}) } });
  }
  await tx.ispyPublisher.update({ where: { id }, data: { deletedAt: new Date(), ...(row.linkedOrganizationId ? { linkedOrganizationId: null } : {}) } });
  if (promos.length) await refreshPromoTypes(tx, promos.map((p) => p.id), actorId);
  return {
    id,
    name: row.name,
    promos: promos.map((p) => ({ id: p.id, organizationId: p.organizationId })),
    undo: { promos: promos.map((p) => ({ id: p.id, pub: p.publicationRefId && ownPubs.has(p.publicationRefId) ? p.publicationRefId : null, src: p.registryLinkSource })) },
  };
}

function removeRow(kind: BulkKind, tx: IspyTx, id: string, actorId: string): Promise<Removed | string> {
  if (kind === "publication") return removePublicationRow(tx, id, actorId);
  if (kind === "guru") return removeGuruRow(tx, id);
  if (kind === "brand") return removeBrandRow(tx, id);
  return removePublisherRow(tx, id, actorId);
}

/** Linked promos per record (what its removal would clear and Undo must remember). */
async function linkedPromoCounts(kind: BulkKind, ids: string[]): Promise<Map<string, number>> {
  if (kind === "brand" || !ids.length) return new Map();
  return ispyDb(async (tx) => {
    if (kind === "guru") {
      const rows = await tx.promoGuru.groupBy({ by: ["guruId"], where: { guruId: { in: ids } }, _count: { _all: true } });
      return new Map(rows.map((r) => [r.guruId, r._count._all]));
    }
    if (kind === "publication") {
      // draft-promos: counts every promo the registry change touches, drafts included (they move too)
      const rows = await tx.promo.groupBy({ by: ["publicationRefId"], where: { publicationRefId: { in: ids } }, _count: { _all: true } });
      return new Map(rows.map((r) => [r.publicationRefId ?? "", r._count._all]));
    }
    // draft-promos: counts every promo the registry change touches, drafts included (they move too)
    const rows = await tx.promo.groupBy({ by: ["publisherRefId"], where: { publisherRefId: { in: ids } }, _count: { _all: true } });
    return new Map(rows.map((r) => [r.publisherRefId ?? "", r._count._all]));
  });
}

/** Run after the response when inside a request; skipped outside one (jobs, tests). */
function later(fn: () => Promise<unknown>) {
  try {
    after(() => fn().catch((error: unknown) => console.error("[publications] bulk follow-up failed", error)));
  } catch {
    // Outside a request: nothing to schedule.
  }
}

/** Remove these records (see the file comment). Each record is its own transaction: one failure does not undo the rest. */
export async function bulkRemove(kind: BulkKind, ids: readonly string[], actorId: string): Promise<BulkRemoveResult> {
  const batch = randomUUID();
  const unique = [...new Set(ids)].slice(0, MAX_BULK);
  const result: BulkRemoveResult = { batch, kind, removed: [], skipped: [], promosUnlinked: 0, inboxesDeleted: 0 };
  // Undo must be complete: refuse up front rather than remember only part of what is cleared.
  const counts = await linkedPromoCounts(kind, unique);
  const total = [...counts.values()].reduce((a, b) => a + b, 0);
  if (total > MAX_PROMOS_PER_BATCH || [...counts.values()].some((n) => n > MAX_PROMOS_PER_RECORD)) {
    result.refused = `Nothing removed: too many linked promos for Undo (${total.toLocaleString("en-US")}). Remove fewer at a time.`;
    return result;
  }
  const promos: { id: string; organizationId: string; recordId: string }[] = [];
  for (const id of unique) {
    const done = await ispyDb((tx) => removeRow(kind, tx, id, actorId), { timeout: 120_000 }).catch((error: unknown) => {
      console.error("[publications] remove failed", kind, id, error);
      return "could not be removed (an error was logged)";
    });
    if (typeof done === "string") {
      result.skipped.push({ id, name: await recordName(kind, id), reason: done });
      continue;
    }
    result.removed.push({ id, name: done.name });
    result.promosUnlinked += done.promos.length;
    for (const p of done.promos) promos.push({ ...p, recordId: id });
    for (const e of done.undo.editors ?? []) {
      await appendOrgAudit(e.o, { actorId, action: "pubsetup.editor.guru_unlinked", targetType: "pubsetup_editor", targetId: e.id, metadata: { guruId: id, reason: "guru_removed", batch } }).catch(() => undefined);
    }
    await appendPlatformAudit({
      actorId,
      action: removedAction(kind),
      targetType: TARGET[kind],
      targetId: id,
      metadata: { batch, via: "bulk", promosUnlinked: done.promos.length, undo: done.undo } as unknown as Prisma.InputJsonValue,
    });
  }
  if (!result.removed.length) return result;
  if (kind === "publication") result.inboxesDeleted = (await deleteDuplicateInboxes().catch(() => ({ deleted: 0, kept: 0 }))).deleted;
  clearRegistryCache();
  clearRecordDirectoryCache();
  for (const r of result.removed.slice(0, NOTE_LIMIT)) scheduleRecordNotes(TARGET[kind], r.id);
  // Each promo whose link cleared: audited on its organization (bounded; the record's audit holds the full list).
  const reason = `${kind}_removed`;
  for (const p of promos.slice(0, PROMO_AUDIT_LIMIT)) {
    await appendOrgAudit(p.organizationId, { actorId, action: "promo.registry_unlinked", targetType: "promo", targetId: p.id, metadata: { reason, recordId: p.recordId, batch } }).catch(() => undefined);
  }
  // The promos' text is matched again (another record may fit; otherwise it opens a review row).
  const promoIds = [...new Set(promos.map((p) => p.id))];
  if (promoIds.length) later(() => runLinkRegistry({ actorId, promoIds }));
  return result;
}

async function recordName(kind: BulkKind, id: string): Promise<string> {
  const row = await ispyDb((tx) => {
    if (kind === "publication") return tx.ispyPublication.findUnique({ where: { id }, select: { name: true } });
    if (kind === "guru") return tx.ispyGuru.findUnique({ where: { id }, select: { name: true } });
    if (kind === "brand") return tx.ispyBrand.findUnique({ where: { id }, select: { name: true } });
    return tx.ispyPublisher.findUnique({ where: { id }, select: { name: true } });
  }).catch(() => null);
  return row?.name ?? "Unknown record";
}

export type UndoResult =
  | { ok: true; kind: BulkKind; restored: number; linksRestored: number; skipped: { id: string; name: string; reason: string }[] }
  | { ok: false; error: string };

const asUndo = (metadata: unknown): UndoData => {
  const m = metadata && typeof metadata === "object" ? (metadata as { undo?: unknown }).undo : null;
  return m && typeof m === "object" ? (m as UndoData) : {};
};

/** A live record (other than `id`) whose name or alias is `name`, among `rows`. */
const nameTaken = (rows: { id: string; name: string; aliases: string[] }[], id: string, names: string[]) => {
  const keys = new Set(names.map(normalizeName).filter(Boolean));
  return rows.find((r) => r.id !== id && [r.name, ...r.aliases].some((n) => keys.has(normalizeName(n))));
};

/** Why this record cannot come back (a live record took its name or pub code meanwhile), or null. */
async function restoreBlocker(kind: BulkKind, tx: IspyTx, id: string): Promise<string | null> {
  if (kind === "publication") {
    const row = await tx.ispyPublication.findUnique({ where: { id }, select: { name: true, aliases: true, code: true, publisherId: true, publisher: { select: { name: true, deletedAt: true } } } });
    if (!row) return "it no longer exists";
    if (row.publisher.deletedAt) return `its publisher ${row.publisher.name} was removed`;
    const live = await tx.ispyPublication.findMany({ where: { publisherId: row.publisherId, deletedAt: null }, select: { id: true, name: true, aliases: true, code: true } });
    const codeClash = row.code ? live.find((p) => p.id !== id && p.code === row.code) : undefined;
    if (codeClash) return `${row.code} now belongs to ${codeClash.name}`;
    const named = nameTaken(live, id, [row.name, ...row.aliases]);
    return named ? `${named.name} now has its name under ${row.publisher.name}` : null;
  }
  if (kind === "guru") {
    const row = await tx.ispyGuru.findUnique({ where: { id }, select: { name: true, aliases: true, feed: true } });
    if (!row) return "it no longer exists";
    const named = nameTaken(await tx.ispyGuru.findMany({ where: { feed: row.feed, isIgnored: false }, select: { id: true, name: true, aliases: true } }), id, [row.name, ...row.aliases]);
    return named ? `the guru ${named.name} now has its name` : null;
  }
  if (kind === "brand") {
    const row = await tx.ispyBrand.findUnique({ where: { id }, select: { name: true, aliases: true, publisherId: true, publisher: { select: { name: true, deletedAt: true } } } });
    if (!row) return "it no longer exists";
    if (row.publisher.deletedAt) return `its publisher ${row.publisher.name} was removed`;
    const named = nameTaken(await tx.ispyBrand.findMany({ where: { publisherId: row.publisherId, deletedAt: null }, select: { id: true, name: true, aliases: true } }), id, [row.name, ...row.aliases]);
    return named ? `the brand ${named.name} now has its name` : null;
  }
  const row = await tx.ispyPublisher.findUnique({ where: { id }, select: { name: true, aliases: true } });
  if (!row) return "it no longer exists";
  const named = nameTaken(await tx.ispyPublisher.findMany({ where: { deletedAt: null }, select: { id: true, name: true, aliases: true } }), id, [row.name, ...row.aliases]);
  return named ? `the publisher ${named.name} now has its name` : null;
}

async function restoreRow(kind: BulkKind, tx: IspyTx, id: string, undo: UndoData, actorId: string): Promise<{ restored: boolean; links: number; reason?: string }> {
  let links = 0;
  const removed =
    kind === "publication" ? Boolean((await tx.ispyPublication.findUnique({ where: { id }, select: { deletedAt: true } }))?.deletedAt)
    : kind === "guru" ? Boolean((await tx.ispyGuru.findUnique({ where: { id }, select: { isIgnored: true } }))?.isIgnored)
    : kind === "brand" ? Boolean((await tx.ispyBrand.findUnique({ where: { id }, select: { deletedAt: true } }))?.deletedAt)
    : Boolean((await tx.ispyPublisher.findUnique({ where: { id }, select: { deletedAt: true } }))?.deletedAt);
  if (!removed) return { restored: false, links, reason: "it is not removed any more" };
  const blocked = await restoreBlocker(kind, tx, id);
  if (blocked) return { restored: false, links, reason: blocked };
  // The registry_link_source a promo had before, put back where the link job has not set one meanwhile.
  const putSource = async (promoId: string, src: string | null | undefined) => {
    if (src) await tx.promo.updateMany({ where: { id: promoId, registryLinkSource: null }, data: { registryLinkSource: src } });
  };
  if (kind === "publication") {
    const row = await tx.ispyPublication.findUniqueOrThrow({ where: { id }, select: { linkedCalendarPublicationId: true } });
    // Its Publication Setup record went to another publication meanwhile: the restored one lets go of it.
    const recordTaken = row.linkedCalendarPublicationId
      ? await tx.ispyPublication.findFirst({ where: { linkedCalendarPublicationId: row.linkedCalendarPublicationId, deletedAt: null, NOT: { id } }, select: { id: true } })
      : null;
    await tx.ispyPublication.update({ where: { id }, data: { deletedAt: null, ...(recordTaken ? { linkedCalendarPublicationId: null } : {}) } });
    for (const p of undo.promos ?? []) {
      const n = await tx.promo.updateMany({ where: { id: p.id, publicationRefId: null, deletedAt: null }, data: { publicationRefId: id } });
      if (n.count) await putSource(p.id, p.src);
      links += n.count;
    }
    if (undo.promos?.length) await refreshPromoTypes(tx, undo.promos.map((p) => p.id), actorId);
    // Big ideas and copy platforms get the publication back, unless someone picked another meanwhile.
    if (undo.copyIdeas?.length) await tx.copyIdea.updateMany({ where: { id: { in: undo.copyIdeas }, publicationId: null, deletedAt: null }, data: { publicationId: id } });
    // A platform sent meanwhile (it has a project now) reads its publication from its promo: it stays unlinked.
    if (undo.copyPlatforms?.length) await tx.copyPlatform.updateMany({ where: { id: { in: undo.copyPlatforms }, publicationId: null, projectId: null, deletedAt: null }, data: { publicationId: id } });
    // Calendar events and repeating series get it back, unless someone picked another meanwhile.
    if (undo.calendarEvents?.length) links += (await tx.calendarEvent.updateMany({ where: { id: { in: undo.calendarEvents }, publicationId: null }, data: { publicationId: id } })).count;
    for (const seriesId of undo.calendarSeries ?? []) {
      await tx.$executeRaw`UPDATE calendar_series SET profile = jsonb_set(coalesce(profile, '{}'::jsonb), '{publicationId}', to_jsonb(${id}::text)) WHERE id = ${seriesId}::uuid AND NOT (coalesce(profile, '{}'::jsonb) ? 'publicationId')`;
    }
    // Retired inboxes reopen (ones deleted because they never received mail are gone, as with any merge).
    for (const inbox of undo.inboxes ?? []) await tx.ispyInbox.updateMany({ where: { id: inbox.id, status: "RETIRED" }, data: { status: inbox.status, statusNote: inbox.note } });
    return { restored: true, links };
  }
  if (kind === "guru") {
    await tx.ispyGuru.update({ where: { id }, data: { isIgnored: false } });
    const rows = undo.promoGurus ?? [];
    if (rows.length) {
      // draft-promos: Undo restores the guru links it removed, drafts included
      const live = new Set((await tx.promo.findMany({ where: { id: { in: rows.map((r) => r.p) }, deletedAt: null }, select: { id: true } })).map((p) => p.id));
      for (const r of rows.filter((x) => live.has(x.p))) {
        const made = await tx.promoGuru.createMany({ data: [{ organizationId: r.o, promoId: r.p, guruId: id, source: r.s }], skipDuplicates: true });
        await putSource(r.p, r.src);
        links += made.count;
      }
    }
    // Editors that were this guru link to it again, unless they were linked to another guru meanwhile.
    for (const e of undo.editors ?? []) links += (await tx.pubEditor.updateMany({ where: { id: e.id, ispyGuruId: null }, data: { ispyGuruId: id } })).count;
    // Copy platforms name it again, unless they were sent meanwhile (a sent platform's gurus are its promo's) or deleted.
    const platformRows = undo.platformGurus ?? [];
    if (platformRows.length) {
      const open = new Set((await tx.copyPlatform.findMany({ where: { id: { in: platformRows.map((r) => r.p) }, projectId: null, deletedAt: null }, select: { id: true } })).map((p) => p.id));
      const back = platformRows.filter((r) => open.has(r.p));
      if (back.length) links += (await tx.copyPlatformGuru.createMany({ data: back.map((r) => ({ organizationId: r.o, platformId: r.p, guruId: id })), skipDuplicates: true })).count;
    }
    // Calendar events host it again (events still there).
    const eventRows = undo.eventGurus ?? [];
    if (eventRows.length) {
      const live = new Set((await tx.calendarEvent.findMany({ where: { id: { in: eventRows.map((r) => r.e) } }, select: { id: true } })).map((e) => e.id));
      const back = eventRows.filter((r) => live.has(r.e));
      if (back.length) links += (await tx.calendarEventGuru.createMany({ data: back.map((r) => ({ organizationId: r.o, eventId: r.e, guruId: id, sortOrder: r.s })), skipDuplicates: true })).count;
    }
    // Issues are by it again, unless they got another guru or someone changed the writer since (their newer choice wins).
    await markSystemWrite(tx);
    for (const r of undo.calendarIssues ?? []) links += (await tx.calendarIssue.updateMany({ where: { id: r.i, guruId: null, writer: r.w }, data: { guruId: id } })).count;
    return { restored: true, links };
  }
  if (kind === "brand") {
    await tx.ispyBrand.update({ where: { id }, data: { deletedAt: null } });
    const pubs = undo.publications ?? [];
    if (pubs.length) links = (await tx.ispyPublication.updateMany({ where: { id: { in: pubs }, brandId: null }, data: { brandId: id } })).count;
    return { restored: true, links };
  }
  await tx.ispyPublisher.update({ where: { id }, data: { deletedAt: null } });
  for (const p of undo.promos ?? []) {
    const n = await tx.promo.updateMany({ where: { id: p.id, publisherRefId: null, deletedAt: null }, data: { publisherRefId: id } });
    if (n.count && p.pub) await tx.promo.updateMany({ where: { id: p.id, publicationRefId: null }, data: { publicationRefId: p.pub } });
    if (n.count) await putSource(p.id, p.src);
    links += n.count;
  }
  if (undo.promos?.length) await refreshPromoTypes(tx, undo.promos.map((p) => p.id), actorId);
  return { restored: true, links };
}

/** Undo a bulk remove: the same ids back, by the person who removed them, within UNDO_HOURS, once. */
export async function undoBulkRemove(batch: string, actorId: string): Promise<UndoResult> {
  if (!/^[0-9a-f-]{36}$/i.test(batch)) return { ok: false, error: "Nothing to undo." };
  const since = new Date(Date.now() - UNDO_HOURS * 3_600_000);
  const audits = await ispyDb((tx) =>
    tx.platformAuditLog.findMany({
      where: { actorId, createdAt: { gte: since }, action: { in: BULK_KINDS.map(removedAction) }, metadata: { path: ["batch"], equals: batch } },
      select: { action: true, targetId: true, metadata: true },
    }),
  );
  if (!audits.length) return { ok: false, error: `Nothing to undo: an undo works for ${UNDO_HOURS} hours, for the person who removed the records.` };
  const kind = BULK_KINDS.find((k) => removedAction(k) === audits[0]!.action)!;
  const already = await ispyDb((tx) => tx.platformAuditLog.count({ where: { action: { in: [restoredAction(kind), `${restoredAction(kind)}_skipped`] }, metadata: { path: ["batch"], equals: batch } } }));
  if (already) return { ok: false, error: "Already undone." };
  let restored = 0;
  let linksRestored = 0;
  const skipped: { id: string; name: string; reason: string }[] = [];
  for (const a of audits) {
    if (!a.targetId) continue;
    const id = a.targetId;
    const undo = asUndo(a.metadata);
    const done = await ispyDb((tx) => restoreRow(kind, tx, id, undo, actorId), { timeout: 120_000 }).catch((error: unknown) => {
      console.error("[publications] restore failed", kind, id, error);
      return { restored: false, links: 0, reason: "could not be restored (an error was logged)" };
    });
    if (!done.restored) {
      skipped.push({ id, name: await recordName(kind, id), reason: done.reason ?? "skipped" });
      await appendPlatformAudit({ actorId, action: `${restoredAction(kind)}_skipped`, targetType: TARGET[kind], targetId: id, metadata: { batch, reason: done.reason ?? "skipped" } });
      continue;
    }
    restored++;
    linksRestored += done.links;
    await appendPlatformAudit({ actorId, action: restoredAction(kind), targetType: TARGET[kind], targetId: id, metadata: { batch, via: "bulk_undo", linksRestored: done.links } });
    if (restored <= NOTE_LIMIT) scheduleRecordNotes(TARGET[kind], id);
  }
  clearRegistryCache();
  clearRecordDirectoryCache();
  return { ok: true, kind, restored, linksRestored, skipped };
}
