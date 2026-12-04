import { NOT_DRAFT_PROMO, platformTx, rawPrisma, tenantDb, type Prisma } from "@pubcommand/db";
import type { EmailExtraction } from "../../../../../modules/intel/index";
import { promoCodeKeys } from "../../../../../modules/promo-studio/performance";
import { loadReportingResult } from "../promo-model/reporting-results";
import { isConsoleOrganization } from "../promo-model/visibility";
import { loadLanding } from "./landing";
import { captureNames, loadNameMaps, withCaptureNames } from "./names";
import { isVideoStale } from "./video";

const UUID = /^[0-9a-f-]{36}$/i;

/** `org`: the console's Organization filter (an organization id); ignored on organization sites. */
export type VideoFilters = { org: string; publisher: string; publication: string; type: string; status: string; q: string; from: string; to: string };

export function readVideoFilters(search: Record<string, string | undefined>): VideoFilters {
  const day = (value: string | undefined) => (value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : "");
  return {
    org: UUID.test(search.org ?? "") ? search.org! : "",
    publisher: (search.publisher ?? "").slice(0, 40),
    publication: (search.publication ?? "").trim().slice(0, 200),
    type: (search.type ?? "").slice(0, 30),
    status: ["QUEUED", "RUNNING", "DONE", "FAILED"].includes(search.status ?? "") ? search.status! : "",
    q: (search.q ?? "").trim().slice(0, 120),
    from: day(search.from),
    to: day(search.to),
  };
}

/** The list's where. `brandId` "" leaves the brand out (the console's every-organization list adds its own scope). */
export function videoWhere(brandId: string, filters: VideoFilters & { expert?: string; topic?: string }): Prisma.IntelVideoWhereInput {
  const where: Prisma.IntelVideoWhereInput = { ...(brandId ? { brandId } : {}), deletedAt: null };
  if (filters.publisher === "none") where.ispyPublisherId = null;
  else if (UUID.test(filters.publisher)) where.ispyPublisherId = filters.publisher;
  // A Publication Setup record by id, or a typed pub code / name (publishers that are not PubCommand organizations).
  if (UUID.test(filters.publication)) where.assignedPublicationId = filters.publication;
  else if (filters.publication) where.AND = [...((where.AND as Prisma.IntelVideoWhereInput[] | undefined) ?? []), { OR: [{ assignedPublicationCode: filters.publication }, { assignedPublicationId: null, assignedPublicationName: filters.publication }] }];
  if (filters.type) where.videoType = filters.type;
  if (filters.status) where.status = filters.status;
  if (filters.from || filters.to) {
    where.createdAt = {
      ...(filters.from ? { gte: new Date(`${filters.from}T00:00:00Z`) } : {}),
      ...(filters.to ? { lt: new Date(new Date(`${filters.to}T00:00:00Z`).getTime() + 86_400_000) } : {}),
    };
  }
  if (filters.q) {
    where.OR = [
      { title: { contains: filters.q, mode: "insensitive" } },
      { url: { contains: filters.q, mode: "insensitive" } },
      { transcript: { contains: filters.q, mode: "insensitive" } },
      { headline: { contains: filters.q, mode: "insensitive" } },
      { promoName: { contains: filters.q, mode: "insensitive" } },
      { creativeCode: { contains: filters.q, mode: "insensitive" } },
      { publisherName: { contains: filters.q, mode: "insensitive" } },
    ];
  }
  // An expert is a registry guru (by id); a topic is Intel's own.
  const and: Prisma.IntelVideoWhereInput[] = [];
  if (filters.expert && UUID.test(filters.expert)) and.push({ ispyGuruIds: { has: filters.expert } });
  if (filters.topic && UUID.test(filters.topic)) and.push({ entityRefs: { some: { entityId: filters.topic } } });
  if (and.length) where.AND = [...((where.AND as Prisma.IntelVideoWhereInput[] | undefined) ?? []), ...and];
  return where;
}

/**
 * Whose videos a list reads. An organization (and brand) reads its own, through the tenant client. The admin console
 * (platform staff only: the caller checks `isConsoleScope`) reads every organization's original videos ("everywhere"),
 * optionally one organization's (`organizationId`). The console workspace's old copies of other organizations' videos
 * (copiedFromId) are left out: the original is the one record. Videos of deleted organizations are left out too (their
 * Master Brain notes stay under Past videos).
 */
export type VideoSource = { kind: "org"; organizationId: string; brandId: string } | { kind: "everywhere"; organizationId: string | null };

export function orgVideoSource(scope: { organizationId: string; brand: { id: string } }): VideoSource {
  return { kind: "org", organizationId: scope.organizationId, brandId: scope.brand.id };
}

async function deletedOrganizationIds(): Promise<string[]> {
  return (await rawPrisma().organization.findMany({ where: { deletedAt: { not: null } }, select: { id: true } })).map((row) => row.id);
}

/** The where for a source: the brand for an organization; every live organization's originals for the console. */
async function sourceWhere(source: VideoSource, extra: Prisma.IntelVideoWhereInput): Promise<Prisma.IntelVideoWhereInput> {
  if (source.kind === "org") return { ...extra, brandId: source.brandId };
  const deleted = await deletedOrganizationIds();
  const only = source.organizationId && UUID.test(source.organizationId) ? source.organizationId : null;
  return { ...extra, copiedFromId: null, organizationId: only ? (deleted.includes(only) ? { in: [] } : only) : { notIn: deleted } };
}

const LIST_SELECT = {
  id: true,
  organizationId: true,
  brandId: true,
  url: true,
  title: true,
  platform: true,
  durationSec: true,
  status: true,
  step: true,
  error: true,
  videoType: true,
  transcriptSource: true,
  extractionStatus: true,
  createdAt: true,
  updatedAt: true,
  headline: true,
  promoName: true,
  creativeCode: true,
  captureSource: true,
  captureKind: true,
  nonAgora: true,
  ispyPublisherId: true,
  publisherName: true,
  assignedPublicationId: true,
  assignedPublicationName: true,
  assignedPublicationCode: true,
  frames: { where: { position: 0 }, select: { position: true } },
} satisfies Prisma.IntelVideoSelect;

/** The newest 100 videos of a source. On the console each row also names its organization and brand (`where`). */
export async function listVideos(source: VideoSource, filters: VideoFilters) {
  const args = { where: await sourceWhere(source, videoWhere(source.kind === "org" ? source.brandId : "", filters)), orderBy: { createdAt: "desc" as const }, take: 100, select: LIST_SELECT };
  const rows = source.kind === "org" ? await tenantDb(source.organizationId).intelVideo.findMany(args) : await platformTx((tx) => tx.intelVideo.findMany(args));
  const owners = source.kind === "everywhere" ? await videoOwners(rows) : null;
  return (await withCaptureNames(rows)).map((row) => ({
    ...row,
    status: isVideoStale(row.status, row.updatedAt) ? "QUEUED" : row.status,
    hasThumb: row.frames.length > 0,
    where: owners?.get(`${row.organizationId}:${row.brandId}`) ?? null,
  }));
}

/** "Banyan Hill · Grey Swan Fraternity" per organization and brand, read from the owners (never copied). */
async function videoOwners(rows: readonly { organizationId: string; brandId: string }[]): Promise<Map<string, { organization: string; brand: string | null }>> {
  const orgIds = [...new Set(rows.map((row) => row.organizationId))];
  const brandIds = [...new Set(rows.map((row) => row.brandId))];
  if (!orgIds.length) return new Map();
  const [orgs, brands] = await Promise.all([
    rawPrisma().organization.findMany({ where: { id: { in: orgIds } }, select: { id: true, name: true } }),
    platformTx((tx) => tx.brand.findMany({ where: { id: { in: brandIds } }, select: { id: true, name: true } })),
  ]);
  const orgName = new Map(orgs.map((org) => [org.id, org.name]));
  const brandName = new Map(brands.map((brand) => [brand.id, brand.name]));
  return new Map(rows.map((row) => [`${row.organizationId}:${row.brandId}`, { organization: orgName.get(row.organizationId) ?? "Unknown organization", brand: brandName.get(row.brandId) ?? null }]));
}

/** The console's Organization filter: every live organization that has videos, by name. */
export async function videoOrganizationOptions(): Promise<{ id: string; name: string }[]> {
  const where = await sourceWhere({ kind: "everywhere", organizationId: null }, { deletedAt: null });
  const rows = await platformTx((tx) => tx.intelVideo.findMany({ where, distinct: ["organizationId"], select: { organizationId: true } }));
  if (!rows.length) return [];
  const orgs = await rawPrisma().organization.findMany({ where: { id: { in: rows.map((row) => row.organizationId) } }, select: { id: true, name: true } });
  return orgs.sort((a, b) => a.name.localeCompare(b.name));
}

/** The publications (by pub code) this source's videos are set to, for the list filter. */
export async function videoPublicationOptions(source: VideoSource): Promise<{ id: string; label: string }[]> {
  const args = {
    where: await sourceWhere(source, { deletedAt: null, OR: [{ assignedPublicationId: { not: null } }, { assignedPublicationCode: { not: null } }, { assignedPublicationName: { not: null } }] }),
    distinct: ["assignedPublicationId" as const, "assignedPublicationCode" as const, "assignedPublicationName" as const],
    select: { assignedPublicationId: true, assignedPublicationCode: true, assignedPublicationName: true },
  };
  const rows = source.kind === "org" ? await tenantDb(source.organizationId).intelVideo.findMany(args) : await platformTx((tx) => tx.intelVideo.findMany(args));
  const options = new Map<string, string>();
  const maps = await loadNameMaps(rows.map((row) => ({ ...row, ispyPublisherId: null, publisherName: null })));
  for (const row of rows) {
    const id = row.assignedPublicationId ?? row.assignedPublicationCode ?? row.assignedPublicationName;
    if (!id || options.has(id)) continue;
    // A Publication Setup record is named by its registry publication; typed ones by their text.
    const names = captureNames({ ...row, ispyPublisherId: null, publisherName: null }, maps);
    options.set(id, names.publicationCode ? `${names.publicationCode} · ${names.publicationName ?? ""}`.replace(/ · $/, "") : (names.publicationName ?? "Publication"));
  }
  return [...options].map(([id, label]) => ({ id, label })).sort((a, b) => a.label.localeCompare(b.label));
}

/** The publishers this source's videos are set to, for the list filter. */
export async function videoPublisherOptions(source: VideoSource): Promise<{ id: string; name: string }[]> {
  const args = { where: await sourceWhere(source, { deletedAt: null, ispyPublisherId: { not: null } }), distinct: ["ispyPublisherId" as const], select: { ispyPublisherId: true, publisherName: true } };
  const rows = source.kind === "org" ? await tenantDb(source.organizationId).intelVideo.findMany(args) : await platformTx((tx) => tx.intelVideo.findMany(args));
  const maps = await loadNameMaps(rows);
  return rows.map((row) => ({ id: row.ispyPublisherId!, name: maps.publishers.get(row.ispyPublisherId!) ?? row.publisherName ?? "Unnamed publisher" })).sort((a, b) => a.name.localeCompare(b.name));
}

export async function videoQueueCounts(source: VideoSource) {
  const [queuedWhere, runningWhere] = await Promise.all([sourceWhere(source, { deletedAt: null, status: "QUEUED" }), sourceWhere(source, { deletedAt: null, status: "RUNNING" })]);
  const count = (where: Prisma.IntelVideoWhereInput) => (source.kind === "org" ? tenantDb(source.organizationId).intelVideo.count({ where }) : platformTx((tx) => tx.intelVideo.count({ where })));
  const [queued, running] = await Promise.all([count(queuedWhere), count(runningWhere)]);
  return { queued, running };
}

/**
 * Where one video lives, for this reader. An organization reads only its own brand's video (no lookup: the query is
 * scoped). The admin console (platform staff) opens any live organization's video where it lives: `own` is false for
 * another organization's video, which the console shows read-only with a link to its organization.
 */
export type VideoHome = { organizationId: string; brandId: string; own: boolean; organizationName: string | null; organizationSlug: string | null; brandName: string | null };

export async function videoHome(scope: { organizationId: string; brand: { id: string; name: string } }, isConsole: boolean, videoId: string): Promise<VideoHome | null> {
  const own: VideoHome = { organizationId: scope.organizationId, brandId: scope.brand.id, own: true, organizationName: null, organizationSlug: null, brandName: scope.brand.name };
  if (!isConsole || !UUID.test(videoId)) return own;
  const row = await platformTx((tx) => tx.intelVideo.findFirst({ where: { id: videoId, deletedAt: null }, select: { organizationId: true, brandId: true } }));
  if (!row || row.organizationId === scope.organizationId) return own;
  const [org, brand] = await Promise.all([
    rawPrisma().organization.findFirst({ where: { id: row.organizationId, deletedAt: null }, select: { name: true, slug: true } }),
    platformTx((tx) => tx.brand.findFirst({ where: { id: row.brandId }, select: { name: true } })),
  ]);
  if (!org) return null;
  return { organizationId: row.organizationId, brandId: row.brandId, own: false, organizationName: org.name, organizationSlug: org.slug, brandName: brand?.name ?? null };
}

export async function loadVideo(organizationId: string, brandId: string, videoId: string, options: { console?: boolean } = {}) {
  if (!UUID.test(videoId)) return null;
  const db = tenantDb(organizationId);
  const video = await db.intelVideo.findFirst({
    where: { id: videoId, brandId, deletedAt: null },
    omit: { pageScreenshot: true },
    include: {
      frames: { orderBy: { position: "asc" }, select: { position: true, atSec: true, size: true } },
      pageShots: { orderBy: { position: "asc" }, select: { position: true, width: true, height: true } },
    },
  });
  if (!video) return null;
  const codeKeys = promoCodeKeys(video.creativeCode);
  const [landing, promo, stats, reporting, maps] = await Promise.all([
    loadLanding(organizationId, video.landingPageId),
    video.analyzerPromoId ? db.promo.findFirst({ where: { ...NOT_DRAFT_PROMO, id: video.analyzerPromoId, deletedAt: null }, select: { id: true, analysisStatus: true, effectivenessScore: true } }) : null,
    // The promo's stats (Promo Analyzer → Insights imports), matched on the creative code.
    codeKeys.length
      ? db.promoPerformance.findMany({
          where: { brandId, codeKey: { in: codeKeys } },
          orderBy: { startDate: "desc" },
          select: { id: true, promoCode: true, label: true, startDate: true, sent: true, clicks: true, orders: true, revenue: true, tier: true, percentile: true },
        })
      : [],
    // Reporting's sales (sales_records), matched on the creative code with spaces and punctuation ignored, so
    // "IMCBLACK26-1" finds "IMCBLACK26 - 1". Money only from this organization's own publications (the console: all).
    codeKeys.length ? (options.console ? Promise.resolve(true) : isConsoleOrganization(organizationId)).then((console) => loadReportingResult(codeKeys, { moneyFor: organizationId, moneyAll: console })) : null,
    loadNameMaps([video]),
  ]);
  return {
    ...video,
    names: captureNames(video, maps),
    status: isVideoStale(video.status, video.updatedAt) ? "QUEUED" : video.status,
    extraction: (video.extraction as unknown as EmailExtraction | null) ?? null,
    landing,
    promo,
    stats,
    reporting,
  };
}

export type LoadedVideo = NonNullable<Awaited<ReturnType<typeof loadVideo>>>;
