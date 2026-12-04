import { appendOrgAudit, tenantDb, type Prisma } from "@pubcommand/db";
import { canManage, type ProjectAccess } from "../../../../../modules/research/access";
import { projectPicks, type ProjectPick } from "../promo-projects/data";
import { refreshBrainNote, removeBrainNote } from "./server";
import { accessFor, LINK_SELECT, rowOwnerOnly, visibleResearchWhere, type ResearchVisibilityViewer } from "./visibility";

/**
 * Research links (docs/DATA-MODEL.md "Promo projects, drafts and Copy tools"): a research project can point at one
 * Big Idea (copy_ideas, the owner's own) and/or one promo project, by id. Linking to an idea makes it owner-only until
 * the idea's copy platform is sent (copy-tools/send.ts moves the link to the new project in the same transaction).
 * Every link and unlink is audited on the research project (ids only, never idea or research text).
 */

type LinkViewer = ResearchVisibilityViewer & { actorId: string; canIdeas: boolean; brand: { name: string } };
type LinkProject = { id: string; brandId: string; ownerId: string; ideaId: string | null; promoProjectId: string | null; shareWithBrain: boolean };

export type LinkChange = { ideaId?: string | null; promoProjectId?: string | null };
export type LinkResult = { ok: true; changed: string[]; ownerOnly: boolean } | { ok: false; error: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** True when the change takes a link away (the caller checks an agent may delete first). */
export function removesLink(project: Pick<LinkProject, "ideaId" | "promoProjectId">, change: LinkChange): boolean {
  return (change.ideaId === null && Boolean(project.ideaId)) || (change.promoProjectId === null && Boolean(project.promoProjectId));
}

/** Set or clear a research project's idea and promo project links, with every check and the audit log. */
export async function setResearchLinks(viewer: LinkViewer, found: { project: LinkProject; access: ProjectAccess }, change: LinkChange): Promise<LinkResult> {
  const { project } = found;
  if (!canManage(found.access)) return { ok: false, error: "Only the owner or an admin can change what this research is linked to." };
  for (const value of [change.ideaId, change.promoProjectId]) if (value && !UUID.test(value)) return { ok: false, error: "Pick from the list." };
  const db = tenantDb(viewer.organizationId);
  let ideaId = project.ideaId;
  let promoProjectId = project.promoProjectId;

  if (change.promoProjectId !== undefined && change.promoProjectId !== project.promoProjectId) {
    if (change.promoProjectId) {
      if (!viewer.canCalendar) return { ok: false, error: "You need Calendar access to link a promo project." };
      const target = await db.promoProject.findFirst({ where: { id: change.promoProjectId, brandId: project.brandId, deletedAt: null }, select: { id: true } });
      if (!target) return { ok: false, error: "Pick a promo project in this brand." };
    }
    promoProjectId = change.promoProjectId;
  }

  if (change.ideaId !== undefined && change.ideaId !== project.ideaId) {
    // An idea is private to its owner: only the research's owner links their own research to their own idea.
    if (project.ownerId !== viewer.userId) return { ok: false, error: "Only the person who owns this research can link it to a Big Idea or unlink it." };
    if (change.ideaId) {
      if (!viewer.canIdeas) return { ok: false, error: "You need Copy tools to link a Big Idea." };
      const idea = await db.copyIdea.findFirst({ where: { id: change.ideaId, ownerId: viewer.userId, brandId: project.brandId, deletedAt: null }, select: { id: true } });
      if (!idea) return { ok: false, error: "Pick one of your own Big Ideas in this brand." };
      // The idea's platform was already sent: the research goes straight to its promo project (the link has moved).
      if (!promoProjectId) {
        const sent = await db.copyPlatform.findFirst({
          where: { ideaId: idea.id, status: "sent", deletedAt: null, project: { is: { deletedAt: null } } },
          orderBy: { sentAt: "asc" },
          select: { projectId: true },
        });
        if (sent?.projectId) promoProjectId = sent.projectId;
      }
    }
    ideaId = change.ideaId;
  }

  const changed: string[] = [];
  if (ideaId !== project.ideaId) changed.push(ideaId ? "research.idea.linked" : "research.idea.unlinked");
  if (promoProjectId !== project.promoProjectId) changed.push(promoProjectId ? "research.promo_project.linked" : "research.promo_project.unlinked");
  if (!changed.length) return { ok: true, changed, ownerOnly: await ownerOnlyNow(viewer.organizationId, project.id) };

  await db.researchProject.updateMany({ where: { id: project.id, deletedAt: null }, data: { ideaId, promoProjectId } });
  for (const action of changed) {
    const metadata = action.startsWith("research.idea.") ? { ideaId: ideaId ?? project.ideaId } : { promoProjectId: promoProjectId ?? project.promoProjectId };
    await appendOrgAudit(viewer.organizationId, { actorId: viewer.actorId, action, targetType: "research_project", targetId: project.id, metadata: metadata as Prisma.InputJsonValue });
  }
  // The Brain note follows: removed while owner-only, written again once on a live promo project.
  if (project.shareWithBrain) await refreshBrainNote({ organizationId: viewer.organizationId, projectId: project.id, brand: viewer.brand, actorId: viewer.actorId });
  return { ok: true, changed, ownerOnly: await ownerOnlyNow(viewer.organizationId, project.id) };
}

/**
 * A promo project was taken off the Calendar: its research loses the project link and keeps its Big Idea link (so
 * research of an idea is owner-only again). Brain notes of research that became owner-only are removed.
 */
export async function unlinkResearchFromRemovedProject(organizationId: string, promoProjectId: string, actorId: string | null): Promise<number> {
  const db = tenantDb(organizationId);
  const rows = await db.researchProject.findMany({ where: { promoProjectId }, select: { id: true, ideaId: true, shareWithBrain: true } });
  if (!rows.length) return 0;
  await db.researchProject.updateMany({ where: { id: { in: rows.map((r) => r.id) }, promoProjectId }, data: { promoProjectId: null } });
  for (const r of rows) {
    await appendOrgAudit(organizationId, { actorId, action: "research.promo_project.unlinked", targetType: "research_project", targetId: r.id, metadata: { promoProjectId, reason: "project_removed" } });
    if (r.ideaId && r.shareWithBrain) await removeBrainNote(organizationId, r.id);
  }
  return rows.length;
}

async function ownerOnlyNow(organizationId: string, projectId: string): Promise<boolean> {
  const row = await tenantDb(organizationId).researchProject.findFirst({ where: { id: projectId }, select: LINK_SELECT });
  return row ? rowOwnerOnly(row) : false;
}

export type LinkedResearch = {
  id: string;
  name: string;
  ownerId: string;
  cards: number;
  sources: number;
  shared: boolean;
  ownerOnly: boolean;
  access: ProjectAccess;
};

/**
 * Research the viewer may open that is linked to this idea or promo project (the Research cards). Owner-only research
 * is listed only for the idea's owner, exactly as on /research.
 */
export async function linkedResearch(viewer: ResearchVisibilityViewer, link: { ideaId: string } | { promoProjectId: string }): Promise<LinkedResearch[]> {
  const rows = await tenantDb(viewer.organizationId).researchProject.findMany({
    where: { AND: [visibleResearchWhere(viewer), { brandId: viewer.brandId }, link] },
    orderBy: { createdAt: "asc" },
    take: 100,
    select: { id: true, name: true, ownerId: true, ...LINK_SELECT, shares: { select: { email: true, permission: true } }, _count: { select: { cards: true, sources: true } } },
  });
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    ownerId: row.ownerId,
    cards: row._count.cards,
    sources: row._count.sources,
    shared: row.shares.length > 0,
    ownerOnly: rowOwnerOnly(row),
    access: accessFor(viewer, row),
  }));
}

/** Research the viewer could link here: for an idea, their own research with no idea yet; for a project, research they manage. */
export async function linkableResearch(viewer: ResearchVisibilityViewer, target: { ideaId: string } | { promoProjectId: string }): Promise<{ id: string; name: string }[]> {
  if (!viewer.canWrite) return [];
  if ("ideaId" in target) {
    return tenantDb(viewer.organizationId).researchProject.findMany({
      where: { brandId: viewer.brandId, ownerId: viewer.userId, deletedAt: null, ideaId: null },
      orderBy: { updatedAt: "desc" },
      take: 200,
      select: { id: true, name: true },
    });
  }
  const rows = await tenantDb(viewer.organizationId).researchProject.findMany({
    where: { AND: [visibleResearchWhere(viewer), { brandId: viewer.brandId }, { OR: [{ promoProjectId: null }, { promoProjectId: { not: target.promoProjectId } }] }] },
    orderBy: { updatedAt: "desc" },
    take: 200,
    select: { id: true, name: true, ownerId: true, ...LINK_SELECT, shares: { select: { email: true, permission: true } } },
  });
  return rows.filter((row) => canManage(accessFor(viewer, row))).map((row) => ({ id: row.id, name: row.name }));
}

/** The viewer's own Big Ideas in this brand (the research form's "Big idea" picker). */
export async function ideaOptions(viewer: LinkViewer): Promise<{ id: string; title: string }[]> {
  if (!viewer.canIdeas) return [];
  return tenantDb(viewer.organizationId).copyIdea.findMany({
    where: { ownerId: viewer.userId, brandId: viewer.brandId, deletedAt: null },
    orderBy: { createdAt: "desc" },
    take: 300,
    select: { id: true, title: true },
  });
}

/** Promo projects in the current brand for the research form's "Promo project" picker (Calendar access only). */
export async function projectOptions(viewer: LinkViewer & { brand: { id: string; name: string } }): Promise<ProjectPick[]> {
  if (!viewer.canCalendar) return [];
  return projectPicks(viewer.organizationId, { id: viewer.brandId, name: viewer.brand.name });
}
