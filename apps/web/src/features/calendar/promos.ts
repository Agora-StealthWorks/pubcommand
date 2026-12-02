import { tenantDb, type Prisma } from "@pubcommand/db";
import { promoBrainNote } from "../../../../../modules/editorial/brain";
import { fromDay, toDay } from "../../../../../modules/editorial/dates";
import { planLaunchEvent, resolvePromoLinks, type ActivityEntry, type PromoLinks } from "../../../../../modules/editorial/promos";
import { teachBrain } from "../brain/teach";
import { registryPublicationForSetup } from "../promo-model/registry-links";
import { UUID } from "./context";

/**
 * The Calendar's own promos (calendar_promos). Nothing here reads or writes Promo Analyzer.
 */

export type PromoPick = { id: string; name: string; stage: string; product: string | null };

/** What a promo row loads of its Publication Setup links (names and code are read from the records). */
export const PROMO_LINKS = {
  publication: { select: { id: true, code: true, name: true } },
  editorLinks: { select: { sortOrder: true, editor: { select: { id: true, name: true } } } },
} as const;

/** A promo row with its links resolved: product is the linked record's code, gurus the editors' names then legacy names. */
export function withLinks<T extends PromoLinks>(row: T) {
  const { editorLinks: _links, ...rest } = row;
  const r = resolvePromoLinks(row);
  return { ...rest, product: r.product, gurus: r.gurus, publicationName: r.publicationName, publicationLinked: r.publicationLinked, editors: r.editors, legacyGurus: r.legacyGurus };
}

/** The brand's live promos for pickers and the board, newest first. */
export async function listPromos(organizationId: string, brandId: string, take = 500) {
  const rows = await tenantDb(organizationId).calendarPromo.findMany({
    where: { brandId, deletedAt: null },
    orderBy: { createdAt: "desc" },
    take,
    select: { id: true, name: true, stage: true, product: true, promoType: true, format: true, writers: true, launchDate: true, launchEstimated: true, targetedDate: true, publication: PROMO_LINKS.publication },
  });
  // The publication code is read from the linked record; the stored text is the fallback.
  return rows.map(({ publication, ...r }) => ({ ...r, product: publication?.code ?? r.product, launchDate: toDay(r.launchDate), targetedDate: toDay(r.targetedDate) }));
}

export type PromoRow = Awaited<ReturnType<typeof listPromos>>[number];

/** One live promo of the brand, or null. Publication code and editor names come from the linked records. */
export async function findPromo(organizationId: string, brandId: string, id: string | null | undefined) {
  if (!id || !UUID.test(id)) return null;
  const row = await tenantDb(organizationId).calendarPromo.findFirst({ where: { id, brandId, deletedAt: null }, include: PROMO_LINKS });
  if (!row) return null;
  return { ...withLinks(row), launchDate: toDay(row.launchDate), targetedDate: toDay(row.targetedDate) };
}

export type LoadedPromo = NonNullable<Awaited<ReturnType<typeof findPromo>>>;

/** Append history entries for a promo. Soft-fails: history never breaks a save. */
export async function logPromoActivity(organizationId: string, promoId: string, actorId: string | null, entries: (Partial<Omit<ActivityEntry, "kind">> & { kind: string; note?: string | null })[]) {
  if (!entries.length) return;
  try {
    const db = tenantDb(organizationId);
    for (const e of entries) {
      await db.calendarPromoActivity.create({
        data: { organizationId, promoId, actorId, kind: e.kind, field: e.field ?? null, fromValue: e.fromValue ?? null, toValue: e.toValue ?? null, note: e.note ?? null },
      });
    }
  } catch (error) {
    console.error("[calendar] could not log promo activity", error);
  }
}

/**
 * Create the promo's launch event once, or keep a live one's name and date in step.
 * Returns the created event id, if one was made.
 */
export async function syncLaunchEvent(input: { organizationId: string; brandId: string; promoId: string; actorId: string | null; defaultEventStage: string }): Promise<string | null> {
  const db = tenantDb(input.organizationId);
  const promo = await findPromo(input.organizationId, input.brandId, input.promoId);
  if (!promo) return null;
  const existing = promo.launchEventId ? await db.calendarEvent.findFirst({ where: { id: promo.launchEventId, brandId: input.brandId }, select: { id: true, deletedAt: true } }) : null;
  const plan = planLaunchEvent(promo, existing ? { live: !existing.deletedAt } : null);
  if (plan.action === "create") {
    const event = await db.calendarEvent.create({
      data: {
        organizationId: input.organizationId,
        brandId: input.brandId,
        name: plan.name,
        eventType: "Sales event",
        format: plan.format,
        stage: input.defaultEventStage,
        eventDate: fromDay(plan.eventDate),
        offer: plan.offer,
        hosts: plan.hosts,
        calendarPromoId: promo.id,
        createdById: input.actorId,
        updatedById: input.actorId,
      },
      select: { id: true },
    });
    // Claim the flag only if nobody else did, so two saves never make two launch events.
    const claimed = await db.calendarPromo.updateMany({ where: { id: promo.id, launchEventCreated: false }, data: { launchEventCreated: true, launchEventId: event.id } });
    if (!claimed.count) {
      await db.calendarEvent.deleteMany({ where: { id: event.id } });
      return null;
    }
    await logPromoActivity(input.organizationId, promo.id, input.actorId, [{ kind: "launchEvent", note: `Launch event added for ${plan.eventDate}` }]);
    return event.id;
  }
  if (plan.action === "update" && existing) {
    await db.calendarEvent.updateMany({ where: { id: existing.id, deletedAt: null }, data: { name: plan.name, eventDate: fromDay(plan.eventDate), updatedById: input.actorId } });
  }
  return null;
}

/** Write or refresh the Brain note for one promo. Soft-fails. */
export async function teachPromo(input: { organizationId: string; promoId: string; actorId: string | null }): Promise<void> {
  try {
    const row = await tenantDb(input.organizationId).calendarPromo.findFirst({ where: { id: input.promoId, deletedAt: null }, include: PROMO_LINKS });
    if (!row) return;
    // The registry publication of its Publication Setup record, keyed like the analyzer's notes, so the Brain can join them.
    const registryPublicationId = await registryPublicationForSetup(row.calendarPublicationId).catch(() => null);
    const note = promoBrainNote({ ...withLinks(row), registryPublicationId, launchDate: toDay(row.launchDate), targetedDate: toDay(row.targetedDate) });
    await teachBrain({
      organizationId: input.organizationId,
      brandId: row.brandId,
      sourceRef: `calendar-promo:${row.id}`,
      title: note.title,
      body: note.body,
      folder: "Marketing Calendar",
      source: "marketing-calendar",
      actorId: input.actorId,
    });
  } catch (error) {
    console.error("[calendar] could not teach the Brain about a promo", error);
  }
}

/** The brand's Publication Setup publications and editors for the promo form's pickers, by id. */
export async function getPromoPickerOptions(organizationId: string, brandId: string): Promise<{ publications: { id: string; code: string; name: string }[]; editors: { id: string; name: string }[] }> {
  const db = tenantDb(organizationId);
  const [publications, editors] = await Promise.all([
    db.calendarPublication.findMany({ where: { brandId, deletedAt: null, active: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, code: true, name: true } }),
    db.pubEditor.findMany({ where: { brandId, deletedAt: null, status: "active" }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }),
  ]);
  return { publications, editors };
}

/**
 * Make a promo's editor links exactly `editorIds`, in that order. The caller checks the ids
 * belong to the promo's brand (the pickers). Returns whether anything changed.
 */
export async function setPromoEditors(organizationId: string, promoId: string, editorIds: string[], tx?: Prisma.TransactionClient): Promise<boolean> {
  // In the promo's own save transaction when given one, so a promo is never saved without its editors.
  const db = tx ?? (tenantDb(organizationId) as unknown as Prisma.TransactionClient);
  const wanted = [...new Set(editorIds)];
  const current = await db.calendarPromoEditor.findMany({ where: { calendarPromoId: promoId }, select: { editorId: true, sortOrder: true } });
  const removed = current.filter((c) => !wanted.includes(c.editorId)).map((c) => c.editorId);
  if (removed.length) await db.calendarPromoEditor.deleteMany({ where: { calendarPromoId: promoId, editorId: { in: removed } } });
  let changed = removed.length > 0;
  for (const [index, editorId] of wanted.entries()) {
    const have = current.find((c) => c.editorId === editorId);
    if (!have) {
      await db.calendarPromoEditor.create({ data: { organizationId, calendarPromoId: promoId, editorId, sortOrder: index } });
      changed = true;
    } else if (have.sortOrder !== index) {
      await db.calendarPromoEditor.updateMany({ where: { calendarPromoId: promoId, editorId }, data: { sortOrder: index } });
      changed = true;
    }
  }
  return changed;
}
