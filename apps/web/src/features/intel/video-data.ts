import { tenantDb, type Prisma } from "@pubcommand/db";
import type { EmailExtraction } from "../../../../../modules/intel/index";
import { promoCodeKeys } from "../../../../../modules/promo-studio/performance";
import { loadLanding } from "./landing";
import { isVideoStale } from "./video";

const UUID = /^[0-9a-f-]{36}$/i;

export type VideoFilters = { publisher: string; publication: string; type: string; status: string; q: string; from: string; to: string };

export function readVideoFilters(search: Record<string, string | undefined>): VideoFilters {
  const day = (value: string | undefined) => (value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : "");
  return {
    publisher: (search.publisher ?? "").slice(0, 40),
    publication: (search.publication ?? "").trim().slice(0, 200),
    type: (search.type ?? "").slice(0, 30),
    status: ["QUEUED", "RUNNING", "DONE", "FAILED"].includes(search.status ?? "") ? search.status! : "",
    q: (search.q ?? "").trim().slice(0, 120),
    from: day(search.from),
    to: day(search.to),
  };
}

export function videoWhere(brandId: string, filters: VideoFilters & { expert?: string; topic?: string }): Prisma.IntelVideoWhereInput {
  const where: Prisma.IntelVideoWhereInput = { brandId, deletedAt: null };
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
  const entityIds = [filters.expert, filters.topic].filter((value): value is string => Boolean(value && UUID.test(value)));
  if (entityIds.length) where.AND = [...((where.AND as Prisma.IntelVideoWhereInput[] | undefined) ?? []), ...entityIds.map((entityId) => ({ entityRefs: { some: { entityId } } }))];
  return where;
}

export async function listVideos(organizationId: string, brandId: string, filters: VideoFilters) {
  const rows = await tenantDb(organizationId).intelVideo.findMany({
    where: videoWhere(brandId, filters),
    orderBy: { createdAt: "desc" },
    take: 100,
    select: {
      id: true,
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
      publisherName: true,
      assignedPublicationName: true,
      assignedPublicationCode: true,
      frames: { where: { position: 0 }, select: { position: true } },
    },
  });
  return rows.map((row) => ({ ...row, status: isVideoStale(row.status, row.updatedAt) ? "QUEUED" : row.status, hasThumb: row.frames.length > 0 }));
}

/** The publications (by pub code) this brand's videos are set to, for the list filter. */
export async function videoPublicationOptions(organizationId: string, brandId: string): Promise<{ id: string; label: string }[]> {
  const rows = await tenantDb(organizationId).intelVideo.findMany({
    where: { brandId, deletedAt: null, OR: [{ assignedPublicationId: { not: null } }, { assignedPublicationCode: { not: null } }, { assignedPublicationName: { not: null } }] },
    distinct: ["assignedPublicationId", "assignedPublicationCode", "assignedPublicationName"],
    select: { assignedPublicationId: true, assignedPublicationCode: true, assignedPublicationName: true },
  });
  const options = new Map<string, string>();
  for (const row of rows) {
    const id = row.assignedPublicationId ?? row.assignedPublicationCode ?? row.assignedPublicationName;
    if (!id || options.has(id)) continue;
    options.set(id, row.assignedPublicationCode ? `${row.assignedPublicationCode} · ${row.assignedPublicationName ?? ""}`.replace(/ · $/, "") : (row.assignedPublicationName ?? "Publication"));
  }
  return [...options].map(([id, label]) => ({ id, label })).sort((a, b) => a.label.localeCompare(b.label));
}

/** The publishers this brand's videos are set to, for the list filter. */
export async function videoPublisherOptions(organizationId: string, brandId: string): Promise<{ id: string; name: string }[]> {
  const rows = await tenantDb(organizationId).intelVideo.findMany({
    where: { brandId, deletedAt: null, ispyPublisherId: { not: null } },
    distinct: ["ispyPublisherId"],
    select: { ispyPublisherId: true, publisherName: true },
  });
  return rows.map((row) => ({ id: row.ispyPublisherId!, name: row.publisherName ?? "Unnamed publisher" })).sort((a, b) => a.name.localeCompare(b.name));
}

export async function videoQueueCounts(organizationId: string, brandId: string) {
  const db = tenantDb(organizationId);
  const [queued, running] = await Promise.all([
    db.intelVideo.count({ where: { brandId, deletedAt: null, status: "QUEUED" } }),
    db.intelVideo.count({ where: { brandId, deletedAt: null, status: "RUNNING" } }),
  ]);
  return { queued, running };
}

export async function loadVideo(organizationId: string, brandId: string, videoId: string) {
  if (!UUID.test(videoId)) return null;
  const db = tenantDb(organizationId);
  const video = await db.intelVideo.findFirst({
    where: { id: videoId, brandId, deletedAt: null },
    omit: { pageScreenshot: true },
    include: { competitor: { select: { id: true, name: true } }, frames: { orderBy: { position: "asc" }, select: { position: true, atSec: true, size: true } } },
  });
  if (!video) return null;
  const codeKeys = promoCodeKeys(video.creativeCode);
  const [landing, promo, stats] = await Promise.all([
    loadLanding(organizationId, video.landingPageId),
    video.analyzerPromoId ? db.promo.findFirst({ where: { id: video.analyzerPromoId, deletedAt: null }, select: { id: true, analysisStatus: true, effectivenessScore: true } }) : null,
    // The promo's stats (Promo Analyzer → Insights imports), matched on the creative code.
    codeKeys.length
      ? db.promoPerformance.findMany({
          where: { brandId, codeKey: { in: codeKeys } },
          orderBy: { startDate: "desc" },
          select: { id: true, promoCode: true, label: true, startDate: true, sent: true, clicks: true, orders: true, revenue: true, tier: true, percentile: true },
        })
      : [],
  ]);
  return {
    ...video,
    status: isVideoStale(video.status, video.updatedAt) ? "QUEUED" : video.status,
    extraction: (video.extraction as unknown as EmailExtraction | null) ?? null,
    landing,
    promo,
    stats,
  };
}

export type LoadedVideo = NonNullable<Awaited<ReturnType<typeof loadVideo>>>;
