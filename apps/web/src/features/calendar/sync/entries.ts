import { buildSiteUrl, can } from "@pubcommand/core";
import { loadAccessSubject, rawPrisma, tenantDb } from "@pubcommand/db";
import { moduleRegistry } from "@pubcommand/modules";
import { addDays, fromDay, toDay, todayIn } from "../../../../../../modules/editorial/dates";
import { eventEntry, issueEntry, launchEntry, type SyncEntry } from "../../../../../../modules/editorial/sync";
import { eventGurus, guruNames } from "../registry-links";
import { loadLaunchDates } from "./launches";

/**
 * What Calendar sync shows: a person's readable brands, and the events, issues and promo launch dates of
 * those brands as SyncEntry items. Shared by the subscribe (ICS) feed and the direct sync job.
 */

export type SyncBrand = { id: string; name: string };

/**
 * The brands a person may see in the Calendar (editorial.read on that brand, Calendar on for the organization),
 * checked now, without a request: links and syncs keep working only while the person keeps access.
 */
export async function readableBrands(organizationId: string, userId: string): Promise<SyncBrand[]> {
  const subject = await loadAccessSubject(organizationId, userId, moduleRegistry.permissionModules());
  if (!subject || !subject.entitledModuleIds.includes("editorial")) return [];
  const brands = await tenantDb(organizationId).brand.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } });
  return brands.filter((b) => can(subject, "editorial.read", { organizationId, brandId: b.id }));
}

/** The organization's slug, for links back to items. Null when it is gone or suspended. */
export async function organizationSlug(organizationId: string): Promise<string | null> {
  const org = await rawPrisma().organization.findUnique({ where: { id: organizationId }, select: { slug: true, suspendedAt: true } });
  return org && !org.suspendedAt ? org.slug : null;
}

function itemUrl(slug: string, pathname: string): string {
  const root = process.env.ROOT_DOMAIN ?? "localhost";
  return buildSiteUrl({ rootDomain: root, requestHost: root, site: { kind: "org", slug }, pathname });
}

/** The default windows: the subscribe feed reaches further back than the direct sync. */
export function feedWindow(now = new Date()) {
  const today = todayIn(undefined, now);
  return { from: addDays(today, -120), to: addDays(today, 540) };
}

export function syncWindow(now = new Date()) {
  const today = todayIn(undefined, now);
  return { from: addDays(today, -30), to: addDays(today, 400) };
}

/** Every item of the brands in [from, to]. Events without a date and deleted items are left out. */
export async function loadSyncEntries(organizationId: string, orgSlug: string, brands: SyncBrand[], from: string, to: string): Promise<SyncEntry[]> {
  if (!brands.length) return [];
  const db = tenantDb(organizationId);
  const brandIds = brands.map((b) => b.id);
  const nameOf = new Map(brands.map((b) => [b.id, b.name]));
  const f = fromDay(from)!;
  const t = fromDay(to)!;
  const [events, issues, launches] = await Promise.all([
    db.calendarEvent.findMany({
      where: { brandId: { in: brandIds }, deletedAt: null, eventDate: { not: null, lte: t }, OR: [{ eventDate: { gte: f } }, { eventEnd: { gte: f } }] },
      select: { id: true, brandId: true, name: true, eventType: true, format: true, stage: true, hosts: true, eventDate: true, eventEnd: true, startTime: true, endTime: true, updatedAt: true },
      orderBy: { eventDate: "asc" },
      take: 3000,
    }),
    db.calendarIssue.findMany({
      where: { brandId: { in: brandIds }, deletedAt: null, mailDate: { gte: f, lte: t } },
      select: { id: true, brandId: true, title: true, publicationCode: true, mailDate: true, status: true, issueType: true, writer: true, guruId: true, updatedAt: true },
      orderBy: { mailDate: "asc" },
      take: 3000,
    }),
    loadLaunchDates(organizationId, brandIds, from, to),
  ]);
  // Names are read from the registry: hosts = the linked gurus, then the guest hosts; writer = the linked guru, else the typed writer.
  const [hostGurus, writerGurus] = await Promise.all([eventGurus(organizationId, events.map((e) => e.id)), guruNames(issues.map((i) => i.guruId))]);
  // A promo's launch shows once, as a launch, not again as its launch event.
  const launchEvents = new Set(launches.map((l) => l.launchEventId).filter(Boolean));
  const out: SyncEntry[] = [];
  for (const e of events) {
    if (launchEvents.has(e.id)) continue;
    const hosts = [...(hostGurus.get(e.id) ?? []).map((g) => g.name), ...e.hosts];
    const item = eventEntry({ ...e, hosts, eventDate: toDay(e.eventDate), eventEnd: toDay(e.eventEnd) }, nameOf.get(e.brandId) ?? "", itemUrl(orgSlug, `/editorial/events/${e.id}`));
    if (item) out.push(item);
  }
  for (const i of issues) {
    const { guruId, ...issue } = i;
    const item = issueEntry({ ...issue, writer: (guruId ? writerGurus.get(guruId) : null) ?? issue.writer, mailDate: toDay(i.mailDate) }, nameOf.get(i.brandId) ?? "", itemUrl(orgSlug, `/editorial/issues/${i.id}`));
    if (item) out.push(item);
  }
  for (const l of launches) {
    const item = launchEntry(l, nameOf.get(l.brandId) ?? "", itemUrl(orgSlug, `/editorial/promos/${l.projectId}`));
    if (item) out.push(item);
  }
  return out;
}
