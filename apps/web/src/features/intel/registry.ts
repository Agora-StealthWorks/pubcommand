import { appendOrgAudit, platformTx, Prisma, rawPrisma, tenantDb, withOrgContext } from "@pubcommand/db";
import { cache } from "react";
import {
  planMerge,
  planRefMove,
  resolveNames,
  type EmailExtraction,
  type EntityKind,
  type RegistryEntry,
} from "../../../../../modules/intel/index";
import { loadRegistryIndex, orgRegistry, type RegistryIndex } from "../promo-model/registry-links";
import { resolveIntelExperts, resolveIntelList, type IntelRegistryList } from "./registry-resolve";

/**
 * What an email or video is linked to. Experts are registry gurus and lists are registry lists (the Publications
 * registry, edited in Console → Publications), stored by id on the email or video (ispy_guru_ids, ispy_list_id).
 * Intel never creates a guru or list: a name that matches none stays as the extracted text. Topics are Intel's own
 * (intel_entities of kind topic, created from the extraction). Old intel_entities rows of kind expert or list are
 * no longer read or written.
 */

const UUID = /^[0-9a-f-]{36}$/i;

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

// ── The Publications registry, as one organization sees it ─────────────────

export type IntelRegistry = { index: RegistryIndex; lists: IntelRegistryList[] };

// Kept for a minute on globalThis (pages and jobs are bundled separately), so an extraction run does not read every
// list once per email; `fresh` (Rebuild links) reads them again.
const LISTS = Symbol.for("pubcommand.intel.registryLists");
type ListCache = { at: number; rows: IntelRegistryList[] };
const LIST_TTL_MS = 60_000;

/** Live, not ignored registry lists (ispy_lists) of live publishers. */
async function loadRegistryLists(options: { fresh?: boolean } = {}): Promise<IntelRegistryList[]> {
  const store = globalThis as unknown as Record<symbol, ListCache | undefined>;
  const hit = store[LISTS];
  if (!options.fresh && hit && Date.now() - hit.at < LIST_TTL_MS) return hit.rows;
  const rows = await platformTx((tx) =>
    tx.ispyList.findMany({
      where: { deletedAt: null, isIgnored: false, publisher: { deletedAt: null } },
      select: { id: true, publisherId: true, publicationId: true, name: true, synonyms: true },
    }),
  );
  store[LISTS] = { at: Date.now(), rows };
  return rows;
}

/** The registry this organization may see (hidden publishers of other organizations left out) and its lists. */
export async function loadIntelRegistry(organizationId: string, options: { fresh?: boolean } = {}): Promise<IntelRegistry> {
  const [index, lists] = await Promise.all([loadRegistryIndex(options), loadRegistryLists(options)]);
  const view = orgRegistry(index, organizationId);
  return { index: view, lists: lists.filter((list) => view.publisherById.has(list.publisherId)) };
}

// ── Topics (Intel's own) ────────────────────────────────────────────────────

/** Every live topic of a brand (ignored ones included, so they are not re-created). */
export async function loadTopics(organizationId: string, brandId: string): Promise<RegistryEntry[]> {
  const rows = await tenantDb(organizationId).intelEntity.findMany({
    where: { brandId, kind: "topic", deletedAt: null },
    select: { id: true, kind: true, name: true, aliases: true, ignored: true },
  });
  return rows.map((row) => ({ ...row, kind: row.kind as EntityKind }));
}

type Target = { emailId: string } | { videoId: string };

/** Links one email or video to its topics, creating missing topics (at most 10 per call). `topics` is updated in place. */
export async function linkTopics(input: { organizationId: string; brandId: string; target: Target; topics: RegistryEntry[]; names: readonly string[] }): Promise<void> {
  const db = tenantDb(input.organizationId);
  const resolved = resolveNames(input.topics, "topic", input.names);
  const keep = new Set(resolved.ids);
  for (const name of resolved.create.slice(0, 10)) {
    const row = await db.intelEntity.create({
      data: { organizationId: input.organizationId, brandId: input.brandId, kind: "topic", name, aliases: [], autoCreated: true },
      select: { id: true },
    });
    input.topics.push({ id: row.id, kind: "topic", name, aliases: [], ignored: false });
    keep.add(row.id);
  }
  const where = "emailId" in input.target ? { emailId: input.target.emailId } : { videoId: input.target.videoId };
  const existing = await db.intelEntityRef.findMany({ where: { ...where, entity: { kind: "topic" } }, select: { id: true, entityId: true } });
  const stale = existing.filter((ref) => !keep.has(ref.entityId)).map((ref) => ref.id);
  if (stale.length) await db.intelEntityRef.deleteMany({ where: { id: { in: stale } } });
  const have = new Set(existing.map((ref) => ref.entityId));
  for (const entityId of keep) {
    if (have.has(entityId)) continue;
    try {
      await db.intelEntityRef.create({ data: { organizationId: input.organizationId, entityId, ...where } });
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
    }
  }
}

// ── Linking ─────────────────────────────────────────────────────────────────

type LinkContext = { registry?: IntelRegistry; topics?: RegistryEntry[] };

/**
 * Link an email from what is stored: its list (from the sender's name, within its publisher) and, once extracted, its
 * experts (registry gurus) and topics. Safe to re-run; it replaces what was linked before.
 */
export async function linkEmail(organizationId: string, brandId: string, emailId: string, context: LinkContext = {}): Promise<void> {
  const db = tenantDb(organizationId);
  const email = await db.intelEmail.findFirst({
    where: { id: emailId, brandId, deletedAt: null },
    select: { id: true, fromName: true, ispyPublisherId: true, extraction: true },
  });
  if (!email) return;
  const registry = context.registry ?? (await loadIntelRegistry(organizationId));
  const extraction = email.extraction as EmailExtraction | null;
  const experts = resolveIntelExperts(registry.index, extraction?.experts ?? [], { publisherId: email.ispyPublisherId });
  const listId = resolveIntelList(registry.index, registry.lists, { fromName: email.fromName }, email.ispyPublisherId);
  await db.intelEmail.updateMany({ where: { id: email.id }, data: { ispyGuruIds: experts.guruIds, ispyListId: listId, registryLinkedAt: new Date() } });
  if (extraction) {
    await linkTopics({ organizationId, brandId, target: { emailId: email.id }, topics: context.topics ?? (await loadTopics(organizationId, brandId)), names: extraction.topics ?? [] });
  }
}

export async function linkVideo(organizationId: string, brandId: string, videoId: string, context: LinkContext = {}): Promise<void> {
  const db = tenantDb(organizationId);
  const video = await db.intelVideo.findFirst({ where: { id: videoId, brandId, deletedAt: null }, select: { id: true, ispyPublisherId: true, extraction: true } });
  if (!video) return;
  const extraction = video.extraction as EmailExtraction | null;
  const registry = context.registry ?? (await loadIntelRegistry(organizationId));
  const experts = resolveIntelExperts(registry.index, extraction?.experts ?? [], { publisherId: video.ispyPublisherId });
  await db.intelVideo.updateMany({ where: { id: video.id }, data: { ispyGuruIds: experts.guruIds, registryLinkedAt: new Date() } });
  if (extraction) {
    await linkTopics({ organizationId, brandId, target: { videoId: video.id }, topics: context.topics ?? (await loadTopics(organizationId, brandId)), names: extraction.topics ?? [] });
  }
}

/** Link emails and videos never linked to the registry yet (older captures). Bounded per call. */
export async function backfillLinks(organizationId: string, brandId: string, limit = 500): Promise<number> {
  const db = tenantDb(organizationId);
  const [emails, videos] = await Promise.all([
    db.intelEmail.findMany({ where: { brandId, deletedAt: null, registryLinkedAt: null }, orderBy: { receivedAt: "desc" }, take: limit, select: { id: true } }),
    db.intelVideo.findMany({ where: { brandId, deletedAt: null, registryLinkedAt: null, extractionStatus: "DONE" }, take: Math.min(limit, 200), select: { id: true } }),
  ]);
  if (!emails.length && !videos.length) return 0;
  const context = { registry: await loadIntelRegistry(organizationId), topics: await loadTopics(organizationId, brandId) };
  // One bad row must not stall the backfill: it is marked done (Rebuild links retries it) and the rest go on.
  for (const row of emails) {
    await linkEmail(organizationId, brandId, row.id, context).catch(async (error: unknown) => {
      console.error("[intel] registry link failed", row.id, error);
      await db.intelEmail.updateMany({ where: { id: row.id }, data: { registryLinkedAt: new Date() } }).catch(() => undefined);
    });
  }
  for (const row of videos) {
    await linkVideo(organizationId, brandId, row.id, context).catch(async (error: unknown) => {
      console.error("[intel] registry link failed", row.id, error);
      await db.intelVideo.updateMany({ where: { id: row.id }, data: { registryLinkedAt: new Date() } }).catch(() => undefined);
    });
  }
  return emails.length + videos.length;
}

/**
 * Every brand with emails or videos not yet linked to the registry (captures from before the registry links, and
 * VidRipper videos, which no Gmail sync touches), each backfilled with a small bound. Run by intel.video-capture.
 */
export async function backfillAllRegistryLinks(perBrand = 100): Promise<number> {
  const brands = await platformTx(async (tx) => {
    const [emails, videos] = await Promise.all([
      tx.intelEmail.findMany({ where: { deletedAt: null, registryLinkedAt: null }, distinct: ["organizationId", "brandId"], select: { organizationId: true, brandId: true }, take: 200 }),
      tx.intelVideo.findMany({ where: { deletedAt: null, registryLinkedAt: null, extractionStatus: "DONE" }, distinct: ["organizationId", "brandId"], select: { organizationId: true, brandId: true }, take: 200 }),
    ]);
    const seen = new Map<string, { organizationId: string; brandId: string }>();
    for (const row of [...emails, ...videos]) seen.set(`${row.organizationId}:${row.brandId}`, row);
    return [...seen.values()];
  });
  let linked = 0;
  for (const { organizationId, brandId } of brands) {
    linked += await backfillLinks(organizationId, brandId, perBrand).catch((error: unknown) => {
      console.error("[intel] registry backfill failed", organizationId, brandId, error);
      return 0;
    });
  }
  return linked;
}

/** Re-link every email and video of a brand (after gurus or lists change in Publications). Bounded per call. */
export async function relinkAll(organizationId: string, brandId: string, limit = 3000): Promise<number> {
  const db = tenantDb(organizationId);
  const context = { registry: await loadIntelRegistry(organizationId, { fresh: true }), topics: await loadTopics(organizationId, brandId) };
  const emails = await db.intelEmail.findMany({ where: { brandId, deletedAt: null }, orderBy: { receivedAt: "desc" }, take: limit, select: { id: true } });
  for (const row of emails) await linkEmail(organizationId, brandId, row.id, context);
  const videos = await db.intelVideo.findMany({ where: { brandId, deletedAt: null, extractionStatus: "DONE" }, take: 500, select: { id: true } });
  for (const row of videos) await linkVideo(organizationId, brandId, row.id, context);
  return emails.length + videos.length;
}

// ── Registry gurus and lists, as this brand's captures use them ─────────────

export type RegistryUse = { id: string; name: string; publisher: string | null; publication: string | null; count: number };

/**
 * The registry gurus (`expert`) or lists (`list`) this brand's live emails and videos are linked to, with how many
 * name each, most used first. Names come from the registry.
 */
// Counted in the database (one row per guru or list), once per request (React cache: the inbox and the tabs ask twice).
export const registryUses = cache(registryUsesUncached);

async function registryUsesUncached(organizationId: string, brandId: string, kind: "expert" | "list"): Promise<RegistryUse[]> {
  const counts = new Map<string, number>();
  if (kind === "expert") {
    const rows = await withOrgContext(rawPrisma(), organizationId, (tx) =>
      tx.$queryRaw<{ id: string; n: bigint }[]>`
        SELECT id::text AS id, count(*) AS n FROM (
          SELECT unnest(ispy_guru_ids) AS id FROM intel_emails WHERE organization_id = ${organizationId}::uuid AND brand_id = ${brandId}::uuid AND deleted_at IS NULL
          UNION ALL
          SELECT unnest(ispy_guru_ids) AS id FROM intel_videos WHERE organization_id = ${organizationId}::uuid AND brand_id = ${brandId}::uuid AND deleted_at IS NULL
        ) ids GROUP BY 1`,
    );
    for (const row of rows) counts.set(row.id, Number(row.n));
  } else {
    const rows = await withOrgContext(rawPrisma(), organizationId, (tx) =>
      tx.$queryRaw<{ id: string; n: bigint }[]>`
        SELECT ispy_list_id::text AS id, count(*) AS n FROM intel_emails
        WHERE organization_id = ${organizationId}::uuid AND brand_id = ${brandId}::uuid AND deleted_at IS NULL AND ispy_list_id IS NOT NULL
        GROUP BY 1`,
    );
    for (const row of rows) counts.set(row.id, Number(row.n));
  }
  if (!counts.size) return [];
  const { index } = await loadIntelRegistry(organizationId);
  const ids = [...counts.keys()];
  let rows: RegistryUse[];
  if (kind === "expert") {
    rows = ids.flatMap((id) => {
      const guru = index.guruById.get(id);
      if (!guru) return [];
      return [{ id, name: guru.name, publisher: guru.publisherId ? (index.publisherById.get(guru.publisherId)?.name ?? null) : null, publication: null, count: counts.get(id)! }];
    });
  } else {
    const lists = await platformTx((tx) => tx.ispyList.findMany({ where: { id: { in: ids }, deletedAt: null }, select: { id: true, name: true, publisherId: true, publicationId: true } }));
    rows = lists
      .filter((list) => index.publisherById.has(list.publisherId))
      .map((list) => ({
        id: list.id,
        name: list.name,
        publisher: index.publisherById.get(list.publisherId)?.name ?? null,
        publication: list.publicationId ? (index.publicationById.get(list.publicationId)?.name ?? null) : null,
        count: counts.get(list.id)!,
      }));
  }
  return rows.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

/** The inbox filter's options: registry gurus or lists this brand's captures are linked to, by name. */
export async function registryOptions(organizationId: string, brandId: string, kind: "expert" | "list"): Promise<{ id: string; name: string }[]> {
  return (await registryUses(organizationId, brandId, kind)).map((row) => ({ id: row.id, name: row.name })).sort((a, b) => a.name.localeCompare(b.name));
}

// ── Topics pages ────────────────────────────────────────────────────────────

export type RegistryFilters = { q: string; show: "active" | "ignored" | "all"; sort: "count" | "name" };

export function readRegistryFilters(search: Record<string, string | undefined>): RegistryFilters {
  return {
    q: (search.q ?? "").trim().slice(0, 120),
    show: search.show === "ignored" || search.show === "all" ? search.show : "active",
    sort: search.sort === "name" ? "name" : "count",
  };
}

const LIVE_REF = { OR: [{ email: { deletedAt: null } }, { video: { deletedAt: null } }] };

export async function listTopics(organizationId: string, brandId: string, filters: RegistryFilters) {
  const where: Prisma.IntelEntityWhereInput = { brandId, kind: "topic", deletedAt: null };
  if (filters.show === "active") where.ignored = false;
  if (filters.show === "ignored") where.ignored = true;
  if (filters.q) where.OR = [{ name: { contains: filters.q, mode: "insensitive" } }, { aliases: { has: filters.q } }];
  const rows = await tenantDb(organizationId).intelEntity.findMany({
    where,
    take: 2000,
    orderBy: { name: "asc" },
    select: { id: true, name: true, aliases: true, ignored: true, autoCreated: true, updatedAt: true, _count: { select: { refs: { where: LIVE_REF } } } },
  });
  const list = rows.map(({ _count, ...row }) => ({ ...row, count: _count.refs }));
  if (filters.sort === "count") list.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  return list;
}

/** Tab counts: registry gurus and lists in use by this brand's captures, and its live topics. */
export async function registryCounts(organizationId: string, brandId: string): Promise<Record<EntityKind, number>> {
  const [experts, lists, topics] = await Promise.all([
    registryUses(organizationId, brandId, "expert"),
    registryUses(organizationId, brandId, "list"),
    tenantDb(organizationId).intelEntity.count({ where: { brandId, kind: "topic", deletedAt: null, ignored: false } }),
  ]);
  return { expert: experts.length, list: lists.length, topic: topics };
}

export async function topicOptions(organizationId: string, brandId: string) {
  return tenantDb(organizationId).intelEntity.findMany({
    where: { brandId, kind: "topic", deletedAt: null, ignored: false },
    orderBy: { name: "asc" },
    take: 1000,
    select: { id: true, name: true },
  });
}

/** One topic and what mentions it. Old expert and list entries are not loaded (they are retired). */
export async function loadTopic(organizationId: string, brandId: string, entityId: string) {
  if (!UUID.test(entityId)) return null;
  const db = tenantDb(organizationId);
  const entity = await db.intelEntity.findFirst({ where: { id: entityId, brandId, deletedAt: null } });
  if (!entity) return null;
  if (entity.kind !== "topic") return { retired: true as const, kind: entity.kind as EntityKind };
  const [count, emails, videos] = await Promise.all([
    db.intelEntityRef.count({ where: { entityId, ...LIVE_REF } }),
    db.intelEmail.findMany({
      where: { brandId, deletedAt: null, entityRefs: { some: { entityId } } },
      orderBy: { receivedAt: "desc" },
      take: 15,
      select: { id: true, subject: true, receivedAt: true, emailType: true, fromAddress: true, ispyPublisherId: true, publisherName: true },
    }),
    db.intelVideo.findMany({
      where: { brandId, deletedAt: null, entityRefs: { some: { entityId } } },
      orderBy: { createdAt: "desc" },
      take: 10,
      select: { id: true, title: true, url: true, createdAt: true, videoType: true },
    }),
  ]);
  return { retired: false as const, ...entity, kind: "topic" as const, count, emails, videos };
}

/** What an email or video is linked to: registry gurus and list (by id, named by the registry), its topics, and the expert names that matched no guru. */
export async function entitiesFor(organizationId: string, target: Target) {
  const db = tenantDb(organizationId);
  const [row, refs] = await Promise.all([
    "emailId" in target
      ? db.intelEmail.findFirst({ where: { id: target.emailId }, select: { ispyGuruIds: true, ispyListId: true, ispyPublisherId: true, extraction: true } })
      : db.intelVideo.findFirst({ where: { id: target.videoId }, select: { ispyGuruIds: true, ispyPublisherId: true, extraction: true } }),
    db.intelEntityRef.findMany({
      where: { ...("emailId" in target ? { emailId: target.emailId } : { videoId: target.videoId }), entity: { kind: "topic" } },
      select: { entity: { select: { id: true, name: true, ignored: true, deletedAt: true } } },
    }),
  ]);
  const out: Record<EntityKind, { id: string; name: string }[]> & { unmatchedExperts: string[] } = { expert: [], list: [], topic: [], unmatchedExperts: [] };
  for (const { entity } of refs) if (!entity.deletedAt && !entity.ignored) out.topic.push({ id: entity.id, name: entity.name });
  if (!row) return out;
  const registry = await loadIntelRegistry(organizationId);
  out.expert = row.ispyGuruIds.flatMap((id) => {
    const guru = registry.index.guruById.get(id);
    return guru ? [{ id, name: guru.name }] : [];
  });
  const listId = "ispyListId" in row ? row.ispyListId : null;
  const list = listId ? registry.lists.find((entry) => entry.id === listId) : null;
  if (list) out.list.push({ id: list.id, name: list.name });
  const extraction = row.extraction as EmailExtraction | null;
  out.unmatchedExperts = resolveIntelExperts(registry.index, extraction?.experts ?? [], { publisherId: row.ispyPublisherId }).unmatched;
  return out;
}

/** Fold topic `sourceId` into topic `targetId`: aliases and links carry over; the source is retired. */
export async function mergeEntities(input: { organizationId: string; brandId: string; sourceId: string; targetId: string; actorId: string }): Promise<{ ok: true; moved: number } | { error: string }> {
  if (!UUID.test(input.sourceId) || !UUID.test(input.targetId)) return { error: "Pick a topic to merge into." };
  const db = tenantDb(input.organizationId);
  const [source, target] = await Promise.all([
    db.intelEntity.findFirst({ where: { id: input.sourceId, brandId: input.brandId, kind: "topic", deletedAt: null } }),
    db.intelEntity.findFirst({ where: { id: input.targetId, brandId: input.brandId, kind: "topic", deletedAt: null } }),
  ]);
  if (!source || !target) return { error: "One of those topics no longer exists." };
  const plan = planMerge({ ...source, kind: "topic" }, { ...target, kind: "topic" });
  if ("error" in plan) return plan;
  const [sourceRefs, targetRefs] = await Promise.all([
    db.intelEntityRef.findMany({ where: { entityId: source.id }, select: { id: true, emailId: true, videoId: true } }),
    db.intelEntityRef.findMany({ where: { entityId: target.id }, select: { emailId: true, videoId: true } }),
  ]);
  const moves = planRefMove(sourceRefs, targetRefs);
  if (moves.drop.length) await db.intelEntityRef.deleteMany({ where: { id: { in: moves.drop } } });
  if (moves.move.length) await db.intelEntityRef.updateMany({ where: { id: { in: moves.move } }, data: { entityId: target.id } });
  await db.intelEntity.updateMany({
    where: { id: target.id },
    data: { aliases: plan.aliases, notes: [target.notes, source.notes].filter(Boolean).join("\n\n") || null, autoCreated: false },
  });
  await db.intelEntity.updateMany({ where: { id: source.id }, data: { deletedAt: new Date(), mergedIntoId: target.id } });
  await appendOrgAudit(input.organizationId, { actorId: input.actorId, action: "intel.registry.merged", targetType: "intel_entity", targetId: `${source.id}->${target.id}` });
  return { ok: true, moved: moves.move.length };
}
