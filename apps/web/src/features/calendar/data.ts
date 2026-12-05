import { tenantDb } from "@pubcommand/db";
import { statsForCalendarIssues } from "../miniblog/stats";
import { fromDay, toDay } from "../../../../../modules/editorial/dates";
import { eventFeedItem, issueFeedItem, type FeedItem } from "../../../../../modules/editorial/stages";
import { eventDates } from "./events";
import { UUID } from "./context";
import { eventGurus, guruNames, listNames, publicationNames, registryPublicationForCode } from "./registry-links";
import { issueRestrictionIds, issueRestrictionNames } from "./restrictions";

export type PublicationView = { id: string; code: string; name: string; color: string; description: string | null; hasLogo: boolean; active: boolean; sortOrder: number };
export type ChannelView = { id: string; name: string; color: string };

/** One brand's id, or several (the Calendar's "All brands in this organization"). */
export type BrandIds = string | string[];
const brandWhere = (brandId: BrandIds) => (Array.isArray(brandId) ? { in: brandId } : brandId);

export async function listPublications(organizationId: string, brandId: BrandIds, includeInactive = false): Promise<PublicationView[]> {
  const rows = await tenantDb(organizationId).calendarPublication.findMany({
    where: { brandId: brandWhere(brandId), ...(includeInactive ? {} : { active: true }) },
    orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
    select: { id: true, code: true, name: true, color: true, description: true, logoMime: true, logoOnDarkMime: true, active: true, sortOrder: true },
  });
  return rows.map(({ logoMime, logoOnDarkMime, ...row }) => ({ ...row, hasLogo: Boolean(logoMime || logoOnDarkMime) }));
}

export async function listChannels(organizationId: string, brandId: BrandIds): Promise<ChannelView[]> {
  const rows = await tenantDb(organizationId).calendarChannel.findMany({
    where: { brandId: brandWhere(brandId) },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    select: { id: true, name: true, color: true },
  });
  // Several brands can each have a channel of the same name: list it once.
  const seen = new Set<string>();
  return rows.filter((c) => !seen.has(c.name) && seen.add(c.name));
}

const EVENT_LIST_SELECT = {
  id: true,
  brandId: true,
  name: true,
  stage: true,
  eventType: true,
  format: true,
  channels: true,
  hosts: true,
  offer: true,
  seriesId: true,
  startTime: true,
  marketingStart: true,
  eventDate: true,
  eventEnd: true,
  marketingEnd: true,
} as const;

export type EventListRow = ReturnType<typeof toEventListRow>;
function toEventListRow(row: {
  id: string;
  brandId: string;
  name: string;
  stage: string;
  eventType: string | null;
  format: string | null;
  channels: string[];
  hosts: string[];
  offer: string | null;
  seriesId: string | null;
  startTime: string | null;
  marketingStart: Date | null;
  eventDate: Date | null;
  eventEnd: Date | null;
  marketingEnd: Date | null;
}) {
  return { ...row, ...eventDates(row) };
}

export type IssueListRow = {
  id: string;
  brandId: string;
  title: string;
  publicationCode: string;
  mailDate: string | null;
  status: string;
  issueType: string | null;
  subjectLines: string[];
  writer: string | null;
  /** Put on the Calendar by its publishing schedule (the schedule feed; calendar_issues.schedule_*). */
  fromSchedule: boolean;
  /** A touched item that is no longer on its schedule ("No longer on the schedule"). */
  offSchedule: boolean;
  /** Content restriction names (read from the brand's list now). */
  restrictions: string[];
  /** Stats of the Mini-Blog post that created this issue (views, unique views, CTR). */
  post: { views: number; uniqueViews: number; clicks: number; ctr: number | null } | null;
};

/** Events whose window overlaps [from, to], and issues mailed in it. Open-ended when bounds are null. */
export async function loadRange(organizationId: string, brandIds: BrandIds, from: string | null, to: string | null) {
  const brandId = brandWhere(brandIds);
  const db = tenantDb(organizationId);
  const f = fromDay(from);
  const t = fromDay(to);
  const eventWhere = {
    brandId,
    deletedAt: null,
    ...(f || t
      ? {
          AND: [
            ...(t ? [{ OR: [{ marketingStart: { lte: t } }, { marketingStart: null, eventDate: { lte: t } }] }] : []),
            ...(f ? [{ OR: [{ marketingEnd: { gte: f } }, { eventEnd: { gte: f } }, { eventDate: { gte: f } }, { eventDate: null, marketingStart: { gte: f } }] }] : []),
          ],
        }
      : {}),
  };
  const [events, issues] = await Promise.all([
    db.calendarEvent.findMany({ where: eventWhere, select: EVENT_LIST_SELECT, orderBy: [{ eventDate: "asc" }, { name: "asc" }], take: 2000 }),
    db.calendarIssue.findMany({
      where: { brandId, deletedAt: null, ...(f || t ? { mailDate: { ...(f ? { gte: f } : {}), ...(t ? { lte: t } : {}) } } : {}) },
      select: { id: true, brandId: true, title: true, publicationCode: true, mailDate: true, status: true, issueType: true, subjectLines: true, writer: true, guruId: true, schedulePublicationId: true, offScheduleAt: true },
      orderBy: [{ mailDate: "asc" }, { title: "asc" }],
      take: 3000,
    }),
  ]);
  const [postStats, hostGurus, writerGurus, restrictionNames] = await Promise.all([
    statsForCalendarIssues(
      organizationId,
      issues.map((issue) => issue.id),
    ).catch((error: unknown) => {
      console.warn("[calendar] Mini-Blog stats not loaded", error);
      return new Map<string, { views: number; uniqueViews: number; clicks: number; ctr: number | null }>();
    }),
    eventGurus(organizationId, events.map((e) => e.id)),
    guruNames(issues.map((i) => i.guruId)),
    issueRestrictionNames(organizationId, issues.map((i) => i.id)),
  ]);
  return {
    // Names are read from the registry here: hosts = the linked gurus, then the guest hosts; writer = the linked guru.
    events: events.map((e) => toEventListRow({ ...e, hosts: [...(hostGurus.get(e.id) ?? []).map((g) => g.name), ...e.hosts] })),
    issues: issues.map(({ mailDate, guruId, schedulePublicationId, offScheduleAt, ...row }): IssueListRow => {
      const post = postStats.get(row.id);
      return {
        ...row,
        fromSchedule: Boolean(schedulePublicationId),
        offSchedule: Boolean(offScheduleAt),
        writer: (guruId ? writerGurus.get(guruId) : null) ?? row.writer,
        restrictions: restrictionNames.get(row.id) ?? [],
        mailDate: toDay(mailDate),
        post: post ? { views: post.views, uniqueViews: post.uniqueViews, clicks: post.clicks, ctr: post.ctr } : null,
      };
    }),
  };
}

/**
 * Upcoming editorial: only the issues, updates and livestreams from `from` to `to` (no events, no promo launches, no
 * Mini-Blog stats), with the writer read from the registry guru.
 */
export async function loadUpcomingIssues(organizationId: string, brandIds: BrandIds, from: string, to: string) {
  const issues = await tenantDb(organizationId).calendarIssue.findMany({
    where: { brandId: brandWhere(brandIds), deletedAt: null, mailDate: { gte: fromDay(from)!, lte: fromDay(to)! }, NOT: { issueType: "promo_launch" } },
    select: { id: true, brandId: true, title: true, publicationCode: true, mailDate: true, status: true, issueType: true, writer: true, guruId: true, schedulePublicationId: true, offScheduleAt: true },
    orderBy: [{ mailDate: "asc" }, { title: "asc" }],
    take: 3000,
  });
  const writerGurus = await guruNames(issues.map((i) => i.guruId));
  return issues.map(({ mailDate, guruId, schedulePublicationId, offScheduleAt, ...row }) => ({
    ...row,
    fromSchedule: Boolean(schedulePublicationId),
    offSchedule: Boolean(offScheduleAt),
    writer: (guruId ? writerGurus.get(guruId) : null) ?? row.writer,
    mailDate: toDay(mailDate),
  }));
}

export function feedItems(range: Awaited<ReturnType<typeof loadRange>>): FeedItem[] {
  return [...range.events.map((e) => eventFeedItem(e)), ...range.issues.map((i) => issueFeedItem(i))];
}

export async function loadEvent(organizationId: string, brandId: string, id: string) {
  if (!UUID.test(id)) return null;
  const db = tenantDb(organizationId);
  const event = await db.calendarEvent.findFirst({ where: { id, brandId, deletedAt: null } });
  if (!event) return null;
  const series = event.seriesId ? await db.calendarSeries.findFirst({ where: { id: event.seriesId } }) : null;
  const followingCount =
    series && event.eventDate
      ? await db.calendarEvent.count({ where: { seriesId: series.id, deletedAt: null, id: { not: event.id }, eventDate: { gte: event.eventDate } } })
      : series
        ? await db.calendarEvent.count({ where: { seriesId: series.id, deletedAt: null, id: { not: event.id } } })
        : 0;
  const [gurus, pubs] = await Promise.all([eventGurus(organizationId, [event.id]), publicationNames([event.publicationId])]);
  const pub = event.publicationId ? pubs.get(event.publicationId) : undefined;
  return {
    event,
    dates: eventDates(event),
    series: series ? { id: series.id, frequency: series.frequency, until: toDay(series.until), active: series.active, startsOn: toDay(series.startsOn) } : null,
    followingCount,
    /** Registry links, names read from the records. `event.hosts` holds only the guest hosts. */
    gurus: gurus.get(event.id) ?? [],
    publication: pub && event.publicationId ? { id: event.publicationId, ...pub } : null,
  };
}

export type LoadedEvent = NonNullable<Awaited<ReturnType<typeof loadEvent>>>;

export async function loadIssue(organizationId: string, brandId: string, id: string) {
  if (!UUID.test(id)) return null;
  const issue = await tenantDb(organizationId).calendarIssue.findFirst({ where: { id, brandId, deletedAt: null } });
  if (!issue) return null;
  const [gurus, lists, registryPublication, restrictionIds, restrictionNames] = await Promise.all([
    guruNames([issue.guruId]),
    listNames([issue.listId]),
    registryPublicationForCode(organizationId, brandId, issue.publicationCode),
    issueRestrictionIds(organizationId, [issue.id]),
    issueRestrictionNames(organizationId, [issue.id]),
  ]);
  return {
    issue,
    mailDate: toDay(issue.mailDate),
    /** Registry links, names read from the records. `issue.writer` holds only a writer who is not a registry guru. */
    guru: issue.guruId && gurus.has(issue.guruId) ? { id: issue.guruId, name: gurus.get(issue.guruId)! } : null,
    list: issue.listId && lists.has(issue.listId) ? { id: issue.listId, name: lists.get(issue.listId)! } : null,
    registryPublication,
    /** Content restrictions: ids (for the form) and names in list order (read from the brand's list). */
    restrictionIds: restrictionIds.get(issue.id) ?? [],
    restrictions: restrictionNames.get(issue.id) ?? [],
  };
}

export type LoadedIssue = NonNullable<Awaited<ReturnType<typeof loadIssue>>>;
