import { appendOrgAudit, tenantDb, type Prisma } from "@pubcommand/db";
import { canManage, type ProjectAccess } from "../../../../../modules/research/access";
import { projectPicks, type ProjectPick } from "../promo-projects/data";
import { refreshBrainNote, removeBrainNote } from "./server";
import { accessFor, isResearchOwnerOnly, LINK_SELECT, rowOwnerOnly, superAdminLook, visibleResearchWhere, type ResearchVisibilityViewer } from "./visibility";

/**
 * Research links (docs/DATA-MODEL.md "Promo projects, drafts and Copy tools"): a research project can point at one
 * Big Idea (copy_ideas, the owner's own) and/or one promo project, by id. Linking to an idea makes it owner-only until
 * the idea's copy platform is sent (copy-tools/send.ts moves the link to the new project in the same transaction).
 * Every link and unlink is audited on the research project (ids only, never idea or research text).
 */

type LinkViewer = ResearchVisibilityViewer & { actorId: string; canIdeas: boolean; brand: { name: string } };
type LinkProject = { id: string; brandId: string; ownerId: string; ideaId: string | null; promoProjectId: string | null; shareWithBrain: boolean };

/** PROMO: research for a promo (always linked to its promo project). EDITORIAL: research for editorial content. */
export type ResearchKind = "PROMO" | "EDITORIAL";
export const RESEARCH_KINDS: readonly ResearchKind[] = ["PROMO", "EDITORIAL"];

export type LinkChange = { ideaId?: string | null; promoProjectId?: string | null };
/**
 * `reopened`: the research was owner-only and no longer is (its Big Idea was unlinked), so the usual rules are back:
 * its shares (how many), the workspace admins, and the Brain when its switch is on. Said plainly in the notice.
 */
export type LinkResult = { ok: true; changed: string[]; ownerOnly: boolean; reopened: { shares: number; brain: boolean } | null } | { ok: false; error: string };
/** The checked links to write (planResearchLinks), or why not. */
export type LinkPlan = { ok: true; ideaId: string | null; promoProjectId: string | null; changed: string[] } | { ok: false; error: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** True when the change takes a link away (the caller checks an agent may delete first). */
export function removesLink(project: Pick<LinkProject, "ideaId" | "promoProjectId">, change: LinkChange): boolean {
  return (change.ideaId === null && Boolean(project.ideaId)) || (change.promoProjectId === null && Boolean(project.promoProjectId));
}

/**
 * Check a link change and work out the links to write, without writing anything. Used by setResearchLinks and by
 * New project (which checks first and then creates the research with its links in one step, so a refused link creates
 * nothing). For a project that does not exist yet pass `{ id: "", brandId, ownerId: viewer.userId, ideaId: null, promoProjectId: null }`.
 */
export async function planResearchLinks(viewer: LinkViewer, project: Omit<LinkProject, "shareWithBrain">, access: ProjectAccess, change: LinkChange): Promise<LinkPlan> {
  if (!canManage(access)) return { ok: false, error: "Only the owner or an admin can change what this research is linked to." };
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
  return { ok: true, ideaId, promoProjectId, changed };
}

/** Audit each link change on a research project (ids only, never idea or research text). */
export async function auditLinkChanges(viewer: LinkViewer, projectId: string, before: { ideaId: string | null; promoProjectId: string | null }, plan: Extract<LinkPlan, { ok: true }>): Promise<void> {
  for (const action of plan.changed) {
    const metadata = action.startsWith("research.idea.") ? { ideaId: plan.ideaId ?? before.ideaId } : { promoProjectId: plan.promoProjectId ?? before.promoProjectId };
    await appendOrgAudit(viewer.organizationId, { actorId: viewer.actorId, action, targetType: "research_project", targetId: projectId, metadata: metadata as Prisma.InputJsonValue });
  }
}

/** Set or clear a research project's idea and promo project links, with every check and the audit log. */
export async function setResearchLinks(viewer: LinkViewer, found: { project: LinkProject; access: ProjectAccess }, change: LinkChange): Promise<LinkResult> {
  const { project } = found;
  const plan = await planResearchLinks(viewer, project, found.access, change);
  if (!plan.ok) return plan;
  const db = tenantDb(viewer.organizationId);
  const wasOwnerOnly = await isResearchOwnerOnly(viewer.organizationId, project.id);
  if (!plan.changed.length) return { ok: true, changed: [], ownerOnly: wasOwnerOnly, reopened: null };

  await db.researchProject.updateMany({ where: { id: project.id, deletedAt: null }, data: { ideaId: plan.ideaId, promoProjectId: plan.promoProjectId } });
  const ownerOnly = await isResearchOwnerOnly(viewer.organizationId, project.id);
  // Whenever a change leaves the research owner-only (an idea linked, or the promo project unlinked from idea
  // research), its public link is turned off; it stays off after it reopens, so nothing is quietly republished.
  if (ownerOnly) await db.researchProject.updateMany({ where: { id: project.id }, data: { publicEnabled: false } });
  await auditLinkChanges(viewer, project.id, project, plan);
  // The Brain note follows: removed while owner-only (or on a draft promo), written again once on a live promo.
  if (project.shareWithBrain) await refreshBrainNote({ organizationId: viewer.organizationId, projectId: project.id, brand: viewer.brand, actorId: viewer.actorId });
  const reopened = wasOwnerOnly && !ownerOnly ? { shares: await db.researchShare.count({ where: { projectId: project.id } }), brain: project.shareWithBrain } : null;
  return { ok: true, changed: plan.changed, ownerOnly, reopened };
}

/**
 * New project with its optional Big idea and Promo project picks: every link is checked first, then the research is
 * created with its links in one write. A refused link means nothing is created.
 */
export async function createResearchWithLinks(
  viewer: LinkViewer,
  input: { name: string; description: string; kind?: ResearchKind; feedId?: string | null },
  change: LinkChange,
): Promise<{ ok: true; id: string; ownerOnly: boolean } | { ok: false; error: string }> {
  const kind = input.kind ?? "PROMO";
  // A Promo project is always for a promo: it points at its promo project record, or at the Big Idea whose copy
  // platform becomes one (copy-tools/send.ts moves the link over). Editorial research has no promo link.
  if (kind === "PROMO" && !change.promoProjectId && !change.ideaId) return { ok: false, error: "Pick the promo project this research is for, or choose Editorial." };
  const draft = { id: "", brandId: viewer.brandId, ownerId: viewer.userId, ideaId: null, promoProjectId: null };
  const plan = change.ideaId || change.promoProjectId ? await planResearchLinks(viewer, draft, "owner", change) : { ok: true as const, ideaId: null, promoProjectId: null, changed: [] as string[] };
  if (!plan.ok) return plan;
  const project = await tenantDb(viewer.organizationId).researchProject.create({
    data: { organizationId: viewer.organizationId, brandId: viewer.brandId, ownerId: viewer.userId, name: input.name, description: input.description, kind, feedId: input.feedId ?? null, ideaId: plan.ideaId, promoProjectId: plan.promoProjectId },
    select: { id: true },
  });
  await appendOrgAudit(viewer.organizationId, { actorId: viewer.actorId, action: "research.project.created", targetType: "research_project", targetId: project.id });
  await auditLinkChanges(viewer, project.id, draft, plan);
  return { ok: true, id: project.id, ownerOnly: await isResearchOwnerOnly(viewer.organizationId, project.id) };
}

/** The plain-language notice after an unlink that reopened sharing (what turns back on, and that admins now see it). */
export function reopenedNotice(reopened: { shares: number; brain: boolean }): string {
  const parts = ["workspace admins can see it"];
  if (reopened.shares) parts.push(`the ${reopened.shares === 1 ? "person" : `${reopened.shares} people`} it is shared with can open it again`);
  if (reopened.brain) parts.push("it teaches the Brain again (Share with the Brain is on)");
  return `This research is no longer owner-only and keeps its name: ${parts.join("; ")}. The public link stays off until you turn it on.`;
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
  // Research of an idea is owner-only again: its public link goes off.
  const withIdea = rows.filter((r) => r.ideaId).map((r) => r.id);
  if (withIdea.length) await db.researchProject.updateMany({ where: { id: { in: withIdea } }, data: { publicEnabled: false } });
  for (const r of rows) {
    await appendOrgAudit(organizationId, { actorId, action: "research.promo_project.unlinked", targetType: "research_project", targetId: r.id, metadata: { promoProjectId, reason: "project_removed" } });
    if (r.ideaId && r.shareWithBrain) await removeBrainNote(organizationId, r.id);
  }
  return rows.length;
}

export type LinkedResearch = {
  id: string;
  name: string;
  ownerId: string;
  cards: number;
  sources: number;
  ownerOnly: boolean;
  /** A platform super admin is looking at someone's owner-only research (shown as such, and audited). */
  superAdminView: boolean;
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
    superAdminView: superAdminLook(viewer, row),
    id: row.id,
    name: row.name,
    ownerId: row.ownerId,
    cards: row._count.cards,
    sources: row._count.sources,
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
