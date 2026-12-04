import { tenantDb } from "@pubcommand/db";
import { organizationPublications } from "../agents/org-registry-tools";
import { ispyDb } from "../ispy/db";
import { teamMembers, type TeamMember } from "../trackrecord/reports";
import { readSections, isUuid, type PlatformSections } from "../../../../../modules/copy-tools/platform";
import type { CopyViewer } from "./context";

export type PubOption = { id: string; name: string; code: string | null; publisherId: string };
export type NamedRecord = { id: string; name: string };

/** The registry publications of the current brand (and the organization's publications with no brand). */
export async function brandPublications(viewer: CopyViewer): Promise<PubOption[]> {
  const rows = await organizationPublications(viewer.organizationId);
  return rows
    .filter((p) => p.brandId === viewer.brandId || p.brandId === null)
    .map((p) => ({ id: p.id, name: p.name, code: p.code, publisherId: p.publisher.id }));
}

/** Gurus linked to these publications in the registry (the guru picker), by name. */
export async function publicationGurus(publicationIds: string[]): Promise<NamedRecord[]> {
  if (!publicationIds.length) return [];
  const links = await ispyDb((tx) =>
    tx.ispyGuruPublication.findMany({
      where: { publicationId: { in: publicationIds }, guru: { isIgnored: false } },
      select: { guru: { select: { id: true, name: true } } },
      take: 2000,
    }),
  );
  const byId = new Map(links.map((l) => [l.guru.id, l.guru.name]));
  return [...byId].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
}

export async function guruNames(ids: string[]): Promise<Map<string, string>> {
  const clean = ids.filter(isUuid);
  if (!clean.length) return new Map();
  const rows = await ispyDb((tx) => tx.ispyGuru.findMany({ where: { id: { in: clean } }, select: { id: true, name: true } }));
  return new Map(rows.map((r) => [r.id, r.name]));
}

export async function publicationNames(ids: (string | null | undefined)[]): Promise<Map<string, { name: string; code: string | null }>> {
  const clean = [...new Set(ids.filter((id): id is string => isUuid(id)))];
  if (!clean.length) return new Map();
  const rows = await ispyDb((tx) => tx.ispyPublication.findMany({ where: { id: { in: clean } }, select: { id: true, name: true, code: true } }));
  return new Map(rows.map((r) => [r.id, { name: r.name, code: r.code }]));
}

/** People who can be the copywriter: active members of the organization. */
export async function copywriterOptions(viewer: CopyViewer): Promise<TeamMember[]> {
  return teamMembers(viewer.organizationId);
}

// ---------------------------------------------------------------------------
// Big ideas: always the signed-in person's own.
// ---------------------------------------------------------------------------

export async function listIdeas(viewer: CopyViewer) {
  const db = tenantDb(viewer.organizationId);
  const ideas = await db.copyIdea.findMany({
    where: { ownerId: viewer.userId, brandId: viewer.brandId, deletedAt: null },
    orderBy: { createdAt: "desc" },
    take: 500,
    select: { id: true, title: true, body: true, status: true, publicationId: true, createdAt: true, updatedAt: true },
  });
  const ids = ideas.map((i) => i.id);
  const platforms = ids.length
    ? await db.copyPlatform.findMany({
        where: { ideaId: { in: ids }, deletedAt: null, OR: [{ status: "sent" }, { authorId: viewer.userId }] },
        orderBy: { createdAt: "asc" },
        select: { id: true, ideaId: true, status: true, versionNo: true, sentAt: true, projectId: true },
      })
    : [];
  return ideas.map((idea) => ({ ...idea, platforms: platforms.filter((p) => p.ideaId === idea.id) }));
}

export async function findIdea(viewer: CopyViewer, ideaId: string) {
  if (!isUuid(ideaId)) return null;
  return tenantDb(viewer.organizationId).copyIdea.findFirst({ where: { id: ideaId, ownerId: viewer.userId, brandId: viewer.brandId, deletedAt: null } });
}

// ---------------------------------------------------------------------------
// Copy platforms: unsent ones are their author's; sent ones the organization's.
// ---------------------------------------------------------------------------

const platformSelect = {
  id: true,
  brandId: true,
  authorId: true,
  ideaId: true,
  projectId: true,
  versionNo: true,
  status: true,
  workingTitle: true,
  publicationId: true,
  platformDate: true,
  sections: true,
  sentAt: true,
  sentById: true,
  createdAt: true,
  updatedAt: true,
  gurus: { select: { guruId: true } },
  project: { select: { id: true, promoId: true, promo: { select: { id: true, title: true, publicationRefId: true } } } },
} as const;

export async function listPlatforms(viewer: CopyViewer) {
  return tenantDb(viewer.organizationId).copyPlatform.findMany({
    where: { brandId: viewer.brandId, deletedAt: null, OR: [{ status: "sent" }, { authorId: viewer.userId }] },
    orderBy: [{ updatedAt: "desc" }],
    take: 500,
    select: platformSelect,
  });
}

export type LoadedPlatform = NonNullable<Awaited<ReturnType<typeof findPlatform>>>;

/** One platform the viewer may see: a sent one in this brand, or their own unsent one. */
export async function findPlatform(viewer: CopyViewer, platformId: string) {
  if (!isUuid(platformId)) return null;
  return tenantDb(viewer.organizationId).copyPlatform.findFirst({
    where: { id: platformId, brandId: viewer.brandId, deletedAt: null, OR: [{ status: "sent" }, { authorId: viewer.userId }] },
    select: platformSelect,
  });
}

/** The platform's title and publication: its own until sent, then its promo's (one record). */
export function platformIdentity(p: Pick<LoadedPlatform, "workingTitle" | "publicationId" | "project">): { title: string; publicationId: string | null } {
  if (p.project?.promo) return { title: p.project.promo.title, publicationId: p.project.promo.publicationRefId };
  return { title: p.workingTitle ?? "", publicationId: p.publicationId };
}

/** The gurus shown on a platform: its own until sent, then its promo's (promo_gurus, role guru). */
export async function platformGuruIds(viewer: CopyViewer, p: Pick<LoadedPlatform, "gurus" | "project">): Promise<string[]> {
  if (!p.project) return p.gurus.map((g) => g.guruId);
  const rows = await tenantDb(viewer.organizationId).promoGuru.findMany({ where: { promoId: p.project.promoId, role: "guru" }, select: { guruId: true } });
  return rows.map((r) => r.guruId);
}

export function sectionsOf(p: { sections: unknown }): PlatformSections {
  return readSections(p.sections);
}

export async function memberNames(viewer: CopyViewer, userIds: (string | null | undefined)[]): Promise<Map<string, string>> {
  const ids = [...new Set(userIds.filter((id): id is string => isUuid(id)))];
  if (!ids.length) return new Map();
  const rows = await tenantDb(viewer.organizationId).membership.findMany({ where: { userId: { in: ids } }, select: { userId: true, user: { select: { name: true, email: true } } } });
  return new Map(rows.map((r) => [r.userId, r.user.name || r.user.email]));
}
