import { rawPrisma, tenantDb, withOrgContext } from "@pubcommand/db";
import { organizationPublications } from "../agents/org-registry-tools";
import { ispyDb } from "../ispy/db";
import type { CalendarRegistry, RegistryGuru } from "./registry-links-core";

/**
 * The Publications registry records a Calendar brand may link (docs/DATA-MODEL.md "Calendar events and issues"), the
 * event ↔ guru link rows, and names read at display time. Events link a registry publication
 * (calendar_events.publication_id) and host gurus (calendar_event_gurus); issues link a guru (guru_id) and a list
 * (list_id). Names always come from the registry records, never from a copy.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ids = (values: readonly (string | null | undefined)[]) => [...new Set(values.filter((v): v is string => typeof v === "string" && UUID.test(v)))];

/**
 * The organization's own registry records for one brand: its publications (this brand's, and the organization's with
 * no brand), the gurus under the organization's publishers or on its publications (the set the migration's backfill
 * matched against), and the live lists of the brand's publications. Sorted by name.
 */
export async function loadCalendarRegistry(organizationId: string, brandId: string): Promise<CalendarRegistry> {
  const own = await organizationPublications(organizationId);
  const brandPubs = own.filter((p) => p.brandId === brandId || p.brandId === null);
  const [gurus, lists] = await ispyDb(async (tx) => {
    const linked = await tx.ispyPublisher.findMany({ where: { linkedOrganizationId: organizationId, deletedAt: null }, select: { id: true } });
    const publisherIds = linked.map((p) => p.id);
    return Promise.all([
      tx.ispyGuru.findMany({
        where: { isIgnored: false, OR: [{ publisherId: { in: publisherIds } }, { publications: { some: { publicationId: { in: own.map((p) => p.id) } } } }] },
        select: { id: true, name: true, aliases: true, publications: { select: { publicationId: true } } },
        take: 3000,
      }),
      tx.ispyList.findMany({ where: { deletedAt: null, publicationId: { in: brandPubs.map((p) => p.id) } }, select: { id: true, name: true, publicationId: true }, take: 3000 }),
    ]);
  });
  const byName = <T extends { name: string }>(a: T, b: T) => a.name.localeCompare(b.name);
  return {
    publications: brandPubs.map((p) => ({ id: p.id, name: p.name, code: p.code, setupRecordId: p.setupRecordId })).sort(byName),
    gurus: gurus.map((g): RegistryGuru => ({ id: g.id, name: g.name, aliases: g.aliases, publicationIds: g.publications.map((l) => l.publicationId) })).sort(byName),
    lists: lists.map((l) => ({ id: l.id, name: l.name, publicationId: l.publicationId! })).sort(byName),
  };
}

// ── names read at display time ─────────────────────────────────────────────

export async function guruNames(values: readonly (string | null | undefined)[]): Promise<Map<string, string>> {
  const wanted = ids(values);
  if (!wanted.length) return new Map();
  const rows = await ispyDb((tx) => tx.ispyGuru.findMany({ where: { id: { in: wanted } }, select: { id: true, name: true } }));
  return new Map(rows.map((r) => [r.id, r.name]));
}

export async function publicationNames(values: readonly (string | null | undefined)[]): Promise<Map<string, { name: string; code: string | null }>> {
  const wanted = ids(values);
  if (!wanted.length) return new Map();
  const rows = await ispyDb((tx) => tx.ispyPublication.findMany({ where: { id: { in: wanted } }, select: { id: true, name: true, code: true } }));
  return new Map(rows.map((r) => [r.id, { name: r.name, code: r.code }]));
}

export async function listNames(values: readonly (string | null | undefined)[]): Promise<Map<string, string>> {
  const wanted = ids(values);
  if (!wanted.length) return new Map();
  const rows = await ispyDb((tx) => tx.ispyList.findMany({ where: { id: { in: wanted } }, select: { id: true, name: true } }));
  return new Map(rows.map((r) => [r.id, r.name]));
}

/** The registry publication of the brand's Publication Setup record with this code (an issue's publication). */
export async function registryPublicationForCode(organizationId: string, brandId: string, code: string): Promise<{ id: string; name: string } | null> {
  if (!code) return null;
  const record = await tenantDb(organizationId).calendarPublication.findFirst({ where: { brandId, code, deletedAt: null }, select: { id: true } });
  if (!record) return null;
  return ispyDb((tx) => tx.ispyPublication.findFirst({ where: { linkedCalendarPublicationId: record.id, deletedAt: null }, select: { id: true, name: true } }));
}

// ── event ↔ guru links ─────────────────────────────────────────────────────

/** Each event's host guru ids, in their order. */
export async function eventGuruIds(organizationId: string, eventIds: readonly string[]): Promise<Map<string, string[]>> {
  const wanted = ids(eventIds);
  const out = new Map<string, string[]>();
  if (!wanted.length) return out;
  const rows = await tenantDb(organizationId).calendarEventGuru.findMany({ where: { eventId: { in: wanted } }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { eventId: true, guruId: true } });
  for (const r of rows) out.set(r.eventId, [...(out.get(r.eventId) ?? []), r.guruId]);
  return out;
}

/** Each event's host gurus as { id, name }, in order. */
export async function eventGurus(organizationId: string, eventIds: readonly string[]): Promise<Map<string, { id: string; name: string }[]>> {
  const links = await eventGuruIds(organizationId, eventIds);
  const names = await guruNames([...links.values()].flat());
  return new Map([...links].map(([eventId, guruIds]) => [eventId, guruIds.flatMap((id) => (names.has(id) ? [{ id, name: names.get(id)! }] : []))]));
}

/** Replace the host gurus of these events (one occurrence, or it and the later ones of its series). */
export async function setEventGurus(organizationId: string, eventIds: readonly string[], guruIds: readonly string[]): Promise<void> {
  const events = ids(eventIds);
  if (!events.length) return;
  await withOrgContext(rawPrisma(), organizationId, async (tx) => {
    await tx.calendarEventGuru.deleteMany({ where: { organizationId, eventId: { in: events } } });
    if (guruIds.length) {
      await tx.calendarEventGuru.createMany({
        data: events.flatMap((eventId) => guruIds.map((guruId, i) => ({ organizationId, eventId, guruId, sortOrder: i }))),
        skipDuplicates: true,
      });
    }
  });
}

/** New occurrences of a series take the host gurus of the occurrence they were planned from. */
export async function copyEventGurus(organizationId: string, fromEventId: string, toEventIds: readonly string[]): Promise<void> {
  if (!toEventIds.length) return;
  const gurus = (await eventGuruIds(organizationId, [fromEventId])).get(fromEventId) ?? [];
  if (gurus.length) await setEventGurus(organizationId, toEventIds, gurus);
}
