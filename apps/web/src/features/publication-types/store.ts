import { appendPlatformAudit, platformTx, type Prisma } from "@pubcommand/db";
import { asModelGroup, cleanLabel, DEFAULT_PUBLICATION_TYPES, KEY_PATTERN, keyFromLabel, MODEL_GROUP_LABEL, sortTypes, type ModelGroup, type PublicationType } from "./core";

/**
 * The publication types list (publication_types, a platform table): reads (cached for a minute, process-wide) and the
 * Console → Admin Settings → Publication types changes. Every change is audited (platform audit, targetType
 * "publication_type"). Keys never change once made: publications store them.
 *
 * Front-end and Back-end are the Promo Model's two groups and Reporting's FRONTEND / BACKEND: they can be renamed
 * and reordered but not archived, and their grading is fixed.
 */

export const BUILT_IN_KEYS: ReadonlySet<string> = new Set(["front_end", "back_end"]);

type Tx = Prisma.TransactionClient;
type Row = { key: string; label: string; modelGroup: string; position: number; archivedAt: Date | null };
const SELECT = { key: true, label: true, modelGroup: true, position: true, archivedAt: true } as const;

const toType = (r: Row): PublicationType => ({ key: r.key, label: r.label, modelGroup: asModelGroup(r.modelGroup) ?? "none", position: r.position, archivedAt: r.archivedAt });

/** Every type (archived too), in list order. */
export async function readPublicationTypes(tx: Tx): Promise<PublicationType[]> {
  const rows: Row[] = await tx.publicationType.findMany({ select: SELECT });
  return sortTypes(rows.map(toType));
}

// Process-wide cache on globalThis (boot code, pages and server actions are bundled separately).
const CACHE = Symbol.for("pubcommand.publicationTypes.cache");
type Cache = { at: number; types: PublicationType[] };
const CACHE_MS = 60_000;
const store = globalThis as unknown as Record<symbol, Cache | undefined>;

/** The list (cached a minute). Falls back to the seeded list if the table cannot be read. */
export async function loadPublicationTypes(options: { fresh?: boolean } = {}): Promise<PublicationType[]> {
  const hit = store[CACHE];
  if (!options.fresh && hit && Date.now() - hit.at < CACHE_MS) return hit.types;
  try {
    const types = await platformTx((tx) => readPublicationTypes(tx));
    store[CACHE] = { at: Date.now(), types };
    return types;
  } catch {
    return hit?.types ?? [...DEFAULT_PUBLICATION_TYPES];
  }
}

export function clearPublicationTypesCache(): void {
  store[CACHE] = undefined;
}

/**
 * Publication Setup records (calendar_publications ids) → their registry publication's type key, read at read time
 * (ispy_publications.linked_calendar_publication_id): the wiki and Publication Setup group by it.
 */
export async function typesOfSetupRecords(recordIds: readonly string[]): Promise<Map<string, string>> {
  const ids = [...new Set(recordIds)];
  if (!ids.length) return new Map();
  const rows = await platformTx((tx) =>
    tx.ispyPublication.findMany({ where: { linkedCalendarPublicationId: { in: ids }, deletedAt: null, funnel: { not: null } }, select: { linkedCalendarPublicationId: true, funnel: true } }),
  );
  return new Map(rows.map((r) => [r.linkedCalendarPublicationId as string, r.funnel as string]));
}

/** Publications (Publication Setup records) with their registry type, and the types list for groupByFunnel. */
export async function withPublicationTypes<T extends { id: string }>(publications: readonly T[]): Promise<{ publications: (T & { publicationType: string | null })[]; types: { key: string; label: string }[] }> {
  const [byRecord, types] = await Promise.all([typesOfSetupRecords(publications.map((p) => p.id)), loadPublicationTypes()]);
  return {
    publications: publications.map((p) => ({ ...p, publicationType: byRecord.get(p.id) ?? null })),
    types: types.map((t) => ({ key: t.key, label: t.label })),
  };
}

/** How many live registry publications have each type key. */
export async function typeUsage(tx: Tx): Promise<Map<string, number>> {
  const rows = await tx.ispyPublication.groupBy({ by: ["funnel"], where: { deletedAt: null, funnel: { not: null } }, _count: { _all: true } });
  return new Map(rows.map((r) => [r.funnel as string, r._count._all]));
}

export type TypeResult = { ok: true; key: string } | { ok: false; error: string };

async function audit(actorId: string | null, action: string, key: string, metadata: Prisma.InputJsonValue): Promise<void> {
  await appendPlatformAudit({ actorId, action, targetType: "publication_type", targetId: key, metadata });
}

/** Add a type. The key comes from the label (or `key` when given) and must be new. */
export async function createPublicationType(input: { label: unknown; modelGroup: unknown; key?: unknown }, actorId: string | null): Promise<TypeResult> {
  const label = cleanLabel(input.label);
  if (!label) return { ok: false, error: "Give the type a name (up to 60 characters)." };
  const modelGroup = asModelGroup(input.modelGroup) ?? "none";
  const key = typeof input.key === "string" && input.key.trim() ? input.key.trim() : keyFromLabel(label);
  if (!KEY_PATTERN.test(key)) return { ok: false, error: "The name needs at least one letter." };
  const result = await platformTx(async (tx): Promise<TypeResult> => {
    const clash = await tx.publicationType.findFirst({ where: { OR: [{ key }, { label: { equals: label, mode: "insensitive" } }] }, select: { key: true, label: true } });
    if (clash) return { ok: false, error: clash.key === key ? `A type with the key "${key}" already exists (${clash.label}).` : `There is already a type called ${clash.label}.` };
    const last = await tx.publicationType.aggregate({ _max: { position: true } });
    await tx.publicationType.create({ data: { key, label, modelGroup, position: (last._max.position ?? -1) + 1 } });
    return { ok: true, key };
  });
  if (!result.ok) return result;
  clearPublicationTypesCache();
  await audit(actorId, "publication_type.created", key, { label, modelGroup });
  return result;
}

/**
 * Rename a type and/or change how the Promo Model grades it. Returns `renamed` when the name changed and `regraded`
 * when the grading changed (both false when nothing changed), so the caller re-resolves the type of the promos linked
 * to its publications and re-teaches their Brain notes only when needed.
 */
export async function updatePublicationType(key: string, input: { label?: unknown; modelGroup?: unknown }, actorId: string | null): Promise<TypeResult & { renamed?: boolean; regraded?: boolean }> {
  const result = await platformTx(async (tx) => {
    const row = await tx.publicationType.findUnique({ where: { key }, select: SELECT });
    if (!row) return { ok: false as const, error: "That publication type no longer exists." };
    const data: { label?: string; modelGroup?: ModelGroup } = {};
    if (input.label !== undefined) {
      const label = cleanLabel(input.label);
      if (!label) return { ok: false as const, error: "Give the type a name (up to 60 characters)." };
      const clash = await tx.publicationType.findFirst({ where: { key: { not: key }, label: { equals: label, mode: "insensitive" } }, select: { label: true } });
      if (clash) return { ok: false as const, error: `There is already a type called ${clash.label}.` };
      if (label !== row.label) data.label = label;
    }
    if (input.modelGroup !== undefined) {
      const group = asModelGroup(input.modelGroup);
      if (!group) return { ok: false as const, error: "Choose how the Promo Model grades it." };
      if (group !== row.modelGroup) {
        if (BUILT_IN_KEYS.has(key)) return { ok: false as const, error: `${row.label} is one of the Promo Model's two groups: its grading cannot change.` };
        data.modelGroup = group;
      }
    }
    if (!Object.keys(data).length) return { ok: true as const, key, changed: null };
    await tx.publicationType.update({ where: { key }, data });
    return { ok: true as const, key, changed: { before: { label: row.label, modelGroup: row.modelGroup }, data } };
  });
  if (!result.ok) return result;
  if (!result.changed) return { ok: true, key, renamed: false, regraded: false };
  clearPublicationTypesCache();
  const { before, data } = result.changed;
  await audit(actorId, "publication_type.updated", key, {
    ...(data.label ? { label: data.label, previousLabel: before.label } : {}),
    ...(data.modelGroup ? { modelGroup: data.modelGroup, previousModelGroup: before.modelGroup, graded: MODEL_GROUP_LABEL[data.modelGroup] } : {}),
  });
  return { ok: true, key, renamed: Boolean(data.label), regraded: Boolean(data.modelGroup) };
}

/** Save the list's order: `keys` in the new order (missing keys keep their place after them). */
export async function reorderPublicationTypes(keys: readonly string[], actorId: string | null): Promise<TypeResult> {
  const changed = await platformTx(async (tx) => {
    const all = await readPublicationTypes(tx);
    const order = [...keys.filter((k) => all.some((t) => t.key === k)), ...all.map((t) => t.key).filter((k) => !keys.includes(k))];
    let n = 0;
    for (const [position, key] of order.entries()) {
      const t = all.find((x) => x.key === key)!;
      if (t.position === position) continue;
      await tx.publicationType.update({ where: { key }, data: { position } });
      n++;
    }
    return n ? order : null;
  });
  if (!changed) return { ok: true, key: "" };
  clearPublicationTypesCache();
  await audit(actorId, "publication_type.reordered", changed[0], { order: changed });
  return { ok: true, key: changed[0] };
}

/**
 * Archive a type: pickers stop offering it. Publications that have it keep it (and keep showing it) until someone
 * changes them; the count is returned so the page can say so. Front-end and Back-end cannot be archived.
 */
export async function archivePublicationType(key: string, actorId: string | null): Promise<TypeResult & { inUse?: number }> {
  if (BUILT_IN_KEYS.has(key)) return { ok: false, error: "Front-end and Back-end are the Promo Model's two groups: they cannot be archived." };
  const result = await platformTx(async (tx) => {
    const row = await tx.publicationType.findUnique({ where: { key }, select: { archivedAt: true } });
    if (!row) return null;
    const inUse = await tx.ispyPublication.count({ where: { funnel: key, deletedAt: null } });
    if (!row.archivedAt) await tx.publicationType.update({ where: { key }, data: { archivedAt: new Date() } });
    return { inUse, was: row.archivedAt };
  });
  if (!result) return { ok: false, error: "That publication type no longer exists." };
  if (result.was) return { ok: true, key, inUse: result.inUse };
  clearPublicationTypesCache();
  await audit(actorId, "publication_type.archived", key, { publicationsWithIt: result.inUse });
  return { ok: true, key, inUse: result.inUse };
}

export async function restorePublicationType(key: string, actorId: string | null): Promise<TypeResult> {
  const restored = await platformTx(async (tx) => (await tx.publicationType.updateMany({ where: { key, archivedAt: { not: null } }, data: { archivedAt: null } })).count);
  if (!restored) return { ok: true, key };
  clearPublicationTypesCache();
  await audit(actorId, "publication_type.restored", key, {});
  return { ok: true, key };
}
