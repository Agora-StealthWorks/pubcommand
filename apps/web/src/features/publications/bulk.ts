import { randomUUID } from "node:crypto";
import { appendOrgAudit, appendPlatformAudit, type Prisma } from "@pubcommand/db";
import { after } from "next/server";
import { ispyDb, type IspyTx } from "../ispy/db";
import { clearRegistryCache, refreshPromoTypes, runLinkRegistry } from "../promo-model/registry-links";
import { scheduleRecordNotes } from "./brain-notes";
import { clearRecordDirectoryCache } from "./records";

/**
 * Bulk remove and undo (console → Publications → Publishers, Brands, Publications, Gurus: tick rows, "Remove N
 * selected"). The same semantics as removing one record in Manage, never a hard delete and never a cascade:
 *
 * - a publication is soft-deleted (`deleted_at`); its inboxes are retired (not deleted);
 * - a guru is ignored (`is_ignored`): it leaves the directories, pickers, matching and the Brain;
 * - a brand is soft-deleted; its publications stay, without a brand;
 * - a publisher is soft-deleted (one linked to a PubCommand organization is skipped: unlink it first).
 *
 * Promos linked to a removed record keep their row, but the link clears (`publication_ref_id` / `publisher_ref_id`
 * null, the `promo_gurus` row removed), so the promo shows up again in the review lists (Unlinked promo fields) and the
 * link job can link it to the right record. Every removed record is audited on the platform (`ispy.<kind>.removed`,
 * with the batch id and what was cleared), each promo whose link cleared on its organization (bounded), the registry
 * cache and the directories' cache are cleared, and the Brain notes of the first NOTE_LIMIT records are rewritten
 * right after (the nightly `publications.brain-sync` does the rest).
 *
 * Undo (the link in the success notice) restores the same ids from the batch's audits: un-delete / un-ignore, the
 * cleared links put back where they are still empty, retired inboxes reopened. Only the person who removed them, within
 * UNDO_HOURS, once. Audited as `ispy.<kind>.restored`.
 */

export const BULK_KINDS = ["publisher", "brand", "publication", "guru"] as const;
export type BulkKind = (typeof BULK_KINDS)[number];
export const isBulkKind = (v: unknown): v is BulkKind => BULK_KINDS.includes(v as BulkKind);

/** At most this many records per bulk remove. */
export const MAX_BULK = 500;
/** Undo works this long after the removal. */
export const UNDO_HOURS = 12;
/** Cleared promo links remembered per record (for undo); more are left to the link job. */
const MAX_REMEMBERED = 1000;
/** Brain notes rewritten right away; the nightly job does the rest. */
const NOTE_LIMIT = 40;
/** Promos audited on their organization per batch. */
const PROMO_AUDIT_LIMIT = 500;

const TARGET: Record<BulkKind, string> = { publisher: "ispy_publisher", brand: "ispy_brand", publication: "ispy_publication", guru: "ispy_guru" };
const removedAction = (kind: BulkKind) => `ispy.${kind}.removed`;
const restoredAction = (kind: BulkKind) => `ispy.${kind}.restored`;

/** What undo needs to put back, stored in the record's removal audit. */
type UndoData = {
  /** Promos whose publication link cleared (publication) / publisher link cleared, with their publication (publisher). */
  promos?: { id: string; pub?: string | null }[];
  /** promo_gurus rows removed (guru). */
  promoGurus?: { p: string; o: string; s: string }[];
  /** Inboxes retired (publication), with their status before. */
  inboxes?: { id: string; status: string; note: string | null }[];
  /** Publications that lost this brand (brand). */
  publications?: string[];
};

type Removed = { id: string; name: string; undo: UndoData; promos: { id: string; organizationId: string }[]; promosCleared: number };

export type BulkRemoveResult = {
  batch: string;
  kind: BulkKind;
  removed: { id: string; name: string }[];
  skipped: { id: string; name: string; reason: string }[];
  promosUnlinked: number;
};

async function removePublicationRow(tx: IspyTx, id: string, actorId: string): Promise<Removed | string> {
  const row = await tx.ispyPublication.findFirst({ where: { id, deletedAt: null }, select: { name: true } });
  if (!row) return "already removed";
  const promos = await tx.promo.findMany({ where: { publicationRefId: id }, select: { id: true, organizationId: true } });
  if (promos.length) await tx.promo.updateMany({ where: { publicationRefId: id }, data: { publicationRefId: null } });
  const inboxes = await tx.ispyInbox.findMany({ where: { publicationId: id, status: { not: "RETIRED" } }, select: { id: true, status: true, statusNote: true } });
  if (inboxes.length) await tx.ispyInbox.updateMany({ where: { id: { in: inboxes.map((i) => i.id) } }, data: { status: "RETIRED", statusNote: "Retired with its publication." } });
  // The Publication Setup link stays on the removed row, so set-up and the inbox poll do not add it back.
  await tx.ispyPublication.update({ where: { id }, data: { deletedAt: new Date() } });
  // Their front-end / back-end no longer comes from this publication's funnel.
  if (promos.length) await refreshPromoTypes(tx, promos.map((p) => p.id), actorId);
  return {
    id,
    name: row.name,
    promos,
    promosCleared: promos.length,
    undo: { promos: promos.slice(0, MAX_REMEMBERED).map((p) => ({ id: p.id })), inboxes: inboxes.map((i) => ({ id: i.id, status: i.status, note: i.statusNote })) },
  };
}

async function removeGuruRow(tx: IspyTx, id: string): Promise<Removed | string> {
  const row = await tx.ispyGuru.findFirst({ where: { id, isIgnored: false }, select: { name: true } });
  if (!row) return "already removed";
  const links = await tx.promoGuru.findMany({ where: { guruId: id }, select: { promoId: true, organizationId: true, source: true } });
  if (links.length) await tx.promoGuru.deleteMany({ where: { guruId: id } });
  await tx.ispyGuru.update({ where: { id }, data: { isIgnored: true } });
  return {
    id,
    name: row.name,
    promos: links.map((l) => ({ id: l.promoId, organizationId: l.organizationId })),
    promosCleared: links.length,
    undo: { promoGurus: links.slice(0, MAX_REMEMBERED).map((l) => ({ p: l.promoId, o: l.organizationId, s: l.source })) },
  };
}

async function removeBrandRow(tx: IspyTx, id: string): Promise<Removed | string> {
  const row = await tx.ispyBrand.findFirst({ where: { id, deletedAt: null }, select: { name: true } });
  if (!row) return "already removed";
  const pubs = await tx.ispyPublication.findMany({ where: { brandId: id }, select: { id: true } });
  if (pubs.length) await tx.ispyPublication.updateMany({ where: { brandId: id }, data: { brandId: null } });
  await tx.ispyBrand.update({ where: { id }, data: { deletedAt: new Date() } });
  return { id, name: row.name, promos: [], promosCleared: 0, undo: { publications: pubs.map((p) => p.id) } };
}

async function removePublisherRow(tx: IspyTx, id: string, actorId: string): Promise<Removed | string> {
  const row = await tx.ispyPublisher.findFirst({ where: { id, deletedAt: null }, select: { name: true, linkedOrganizationId: true } });
  if (!row) return "already removed";
  if (row.linkedOrganizationId) return "linked to a PubCommand organization: unlink it first (Organizations → the organization → Publisher)";
  const ownPubs = new Set((await tx.ispyPublication.findMany({ where: { publisherId: id }, select: { id: true } })).map((p) => p.id));
  const promos = await tx.promo.findMany({ where: { publisherRefId: id }, select: { id: true, organizationId: true, publicationRefId: true } });
  for (const p of promos) {
    // Its publication goes with it when that publication is this publisher's (a publication has one publisher).
    const clearPub = p.publicationRefId && ownPubs.has(p.publicationRefId);
    await tx.promo.update({ where: { id: p.id }, data: { publisherRefId: null, ...(clearPub ? { publicationRefId: null } : {}) } });
  }
  await tx.ispyPublisher.update({ where: { id }, data: { deletedAt: new Date() } });
  if (promos.length) await refreshPromoTypes(tx, promos.map((p) => p.id), actorId);
  return {
    id,
    name: row.name,
    promos: promos.map((p) => ({ id: p.id, organizationId: p.organizationId })),
    promosCleared: promos.length,
    undo: { promos: promos.slice(0, MAX_REMEMBERED).map((p) => ({ id: p.id, pub: p.publicationRefId && ownPubs.has(p.publicationRefId) ? p.publicationRefId : null })) },
  };
}

function removeRow(kind: BulkKind, tx: IspyTx, id: string, actorId: string): Promise<Removed | string> {
  if (kind === "publication") return removePublicationRow(tx, id, actorId);
  if (kind === "guru") return removeGuruRow(tx, id);
  if (kind === "brand") return removeBrandRow(tx, id);
  return removePublisherRow(tx, id, actorId);
}

/** Run after the response when inside a request; now (awaited by nobody) outside one (jobs, tests skip it). */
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
  const result: BulkRemoveResult = { batch, kind, removed: [], skipped: [], promosUnlinked: 0 };
  const promos: { id: string; organizationId: string; recordId: string }[] = [];
  for (const id of unique) {
    const done = await ispyDb((tx) => removeRow(kind, tx, id, actorId), { timeout: 120_000 }).catch((error: unknown) => (error instanceof Error ? error.message : "failed"));
    if (typeof done === "string") {
      result.skipped.push({ id, name: await recordName(kind, id), reason: done });
      continue;
    }
    result.removed.push({ id, name: done.name });
    result.promosUnlinked += done.promosCleared;
    for (const p of done.promos) promos.push({ ...p, recordId: id });
    await appendPlatformAudit({
      actorId,
      action: removedAction(kind),
      targetType: TARGET[kind],
      targetId: id,
      metadata: { batch, via: "bulk", promosUnlinked: done.promosCleared, undo: done.undo } as unknown as Prisma.InputJsonValue,
    });
  }
  if (!result.removed.length) return result;
  clearRegistryCache();
  clearRecordDirectoryCache();
  for (const r of result.removed.slice(0, NOTE_LIMIT)) scheduleRecordNotes(TARGET[kind], r.id);
  // Each promo whose link cleared: audited on its organization (bounded; the record's audit holds the full count).
  const reason = `${kind}_removed`;
  for (const p of promos.slice(0, PROMO_AUDIT_LIMIT)) {
    await appendOrgAudit(p.organizationId, { actorId, action: "promo.registry_unlinked", targetType: "promo", targetId: p.id, metadata: { reason, recordId: p.recordId, batch } }).catch(() => undefined);
  }
  // The promos' text is matched again (another record may fit; otherwise it opens a review row).
  const promoIds = [...new Set(promos.map((p) => p.id))].slice(0, 2000);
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

export type UndoResult = { ok: true; kind: BulkKind; restored: number; linksRestored: number } | { ok: false; error: string };

const asUndo = (metadata: unknown): UndoData => {
  const m = metadata && typeof metadata === "object" ? (metadata as { undo?: unknown }).undo : null;
  return m && typeof m === "object" ? (m as UndoData) : {};
};

async function restoreRow(kind: BulkKind, tx: IspyTx, id: string, undo: UndoData, actorId: string): Promise<{ restored: boolean; links: number }> {
  let links = 0;
  if (kind === "publication") {
    const row = await tx.ispyPublication.findUnique({ where: { id }, select: { deletedAt: true, linkedCalendarPublicationId: true } });
    if (!row?.deletedAt) return { restored: false, links };
    // Its Publication Setup record went to another publication meanwhile: the restored one lets go of it.
    const recordTaken = row.linkedCalendarPublicationId
      ? await tx.ispyPublication.findFirst({ where: { linkedCalendarPublicationId: row.linkedCalendarPublicationId, deletedAt: null, NOT: { id } }, select: { id: true } })
      : null;
    await tx.ispyPublication.update({ where: { id }, data: { deletedAt: null, ...(recordTaken ? { linkedCalendarPublicationId: null } : {}) } });
    const promoIds = (undo.promos ?? []).map((p) => p.id);
    if (promoIds.length) {
      links = (await tx.promo.updateMany({ where: { id: { in: promoIds }, publicationRefId: null, deletedAt: null }, data: { publicationRefId: id } })).count;
      await refreshPromoTypes(tx, promoIds, actorId);
    }
    for (const inbox of undo.inboxes ?? []) await tx.ispyInbox.updateMany({ where: { id: inbox.id, status: "RETIRED" }, data: { status: inbox.status, statusNote: inbox.note } });
    return { restored: true, links };
  }
  if (kind === "guru") {
    const row = await tx.ispyGuru.findUnique({ where: { id }, select: { isIgnored: true } });
    if (!row?.isIgnored) return { restored: false, links };
    await tx.ispyGuru.update({ where: { id }, data: { isIgnored: false } });
    const rows = undo.promoGurus ?? [];
    if (rows.length) {
      const live = new Set((await tx.promo.findMany({ where: { id: { in: rows.map((r) => r.p) }, deletedAt: null }, select: { id: true } })).map((p) => p.id));
      const data = rows.filter((r) => live.has(r.p)).map((r) => ({ organizationId: r.o, promoId: r.p, guruId: id, source: r.s }));
      if (data.length) links = (await tx.promoGuru.createMany({ data, skipDuplicates: true })).count;
    }
    return { restored: true, links };
  }
  if (kind === "brand") {
    const row = await tx.ispyBrand.findUnique({ where: { id }, select: { deletedAt: true } });
    if (!row?.deletedAt) return { restored: false, links };
    await tx.ispyBrand.update({ where: { id }, data: { deletedAt: null } });
    const pubs = undo.publications ?? [];
    if (pubs.length) links = (await tx.ispyPublication.updateMany({ where: { id: { in: pubs }, brandId: null }, data: { brandId: id } })).count;
    return { restored: true, links };
  }
  const row = await tx.ispyPublisher.findUnique({ where: { id }, select: { deletedAt: true } });
  if (!row?.deletedAt) return { restored: false, links };
  await tx.ispyPublisher.update({ where: { id }, data: { deletedAt: null } });
  for (const p of undo.promos ?? []) {
    const n = await tx.promo.updateMany({ where: { id: p.id, publisherRefId: null, deletedAt: null }, data: { publisherRefId: id } });
    if (n.count && p.pub) await tx.promo.updateMany({ where: { id: p.id, publicationRefId: null }, data: { publicationRefId: p.pub } });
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
  const already = await ispyDb((tx) => tx.platformAuditLog.count({ where: { action: restoredAction(kind), metadata: { path: ["batch"], equals: batch } } }));
  if (already) return { ok: false, error: "Already undone." };
  let restored = 0;
  let linksRestored = 0;
  for (const a of audits) {
    if (!a.targetId) continue;
    const id = a.targetId;
    const undo = asUndo(a.metadata);
    const done = await ispyDb((tx) => restoreRow(kind, tx, id, undo, actorId), { timeout: 120_000 }).catch(() => ({ restored: false, links: 0 }));
    if (!done.restored) continue;
    restored++;
    linksRestored += done.links;
    await appendPlatformAudit({ actorId, action: restoredAction(kind), targetType: TARGET[kind], targetId: id, metadata: { batch, via: "bulk_undo", linksRestored: done.links } });
    if (restored <= NOTE_LIMIT) scheduleRecordNotes(TARGET[kind], id);
  }
  clearRegistryCache();
  clearRecordDirectoryCache();
  return { ok: true, kind, restored, linksRestored };
}
