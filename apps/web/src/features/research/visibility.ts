import { tenantDb, type Prisma } from "@pubcommand/db";
import { isOwnerOnly, normalizeEmail, projectAccess, type LinkState, type ProjectAccess } from "../../../../../modules/research/access";

/**
 * Who may see which research project, for every reader (the list, its search, the project page, exports, the agent
 * routes, the capture page, the Brain, the public link and Usage). Kept free of request helpers so database tests can
 * call it. The rule (modules/research/access.ts): research linked to a Big Idea and to no live promo project is
 * owner-only: the idea's owner and a platform super admin, nobody else (no admins' override, no shares).
 */

/** What a reader needs to know about the person looking. */
export type ResearchVisibilityViewer = {
  organizationId: string;
  brandId: string;
  userId: string;
  email: string;
  /** Workspace admins (settings.manage) see and manage every project that is not owner-only. */
  isAdmin: boolean;
  canWrite: boolean;
  /** A platform super admin (not impersonating, not an agent): may read owner-only research, as for ideas. */
  isSuperAdmin: boolean;
  /** May open promo projects (Calendar: editorial entitled and editorial.read): sees research linked to a live one. */
  canCalendar: boolean;
};

/** Linked to a live (not removed) promo project. */
const LIVE_PROJECT = { promoProject: { is: { deletedAt: null } } } satisfies Prisma.ResearchProjectWhereInput;

/** Not owner-only (no idea, or a live promo project). Readers that serve nobody in particular (public link) use it. */
export const NOT_OWNER_ONLY = { OR: [{ ideaId: null }, LIVE_PROJECT] } satisfies Prisma.ResearchProjectWhereInput;

/** The where clause for research projects this viewer may open (any brand: callers add their own brand filter). */
export function visibleResearchWhere(viewer: ResearchVisibilityViewer): Prisma.ResearchProjectWhereInput {
  // Owner-only research is the idea owner's alone.
  const ownerOnlyRule: Prisma.ResearchProjectWhereInput = viewer.isSuperAdmin ? {} : { OR: [{ ideaId: null }, LIVE_PROJECT, { idea: { is: { ownerId: viewer.userId } } }] };
  const normal: Prisma.ResearchProjectWhereInput =
    viewer.isAdmin || viewer.isSuperAdmin
      ? {}
      : {
          OR: [
            { ownerId: viewer.userId },
            { shares: { some: { email: normalizeEmail(viewer.email) } } },
            { idea: { is: { ownerId: viewer.userId } } },
            ...(viewer.canCalendar ? [LIVE_PROJECT] : []),
          ],
        };
  return { AND: [{ deletedAt: null }, ownerOnlyRule, normal] };
}

/** The link fields every access check needs. */
export const LINK_SELECT = {
  ideaId: true,
  promoProjectId: true,
  idea: { select: { ownerId: true } },
  promoProject: { select: { deletedAt: true } },
} as const;

type LinkRow = { ideaId: string | null; promoProjectId: string | null; idea: { ownerId: string } | null; promoProject: { deletedAt: Date | null } | null };

export function linkState(row: LinkRow): LinkState {
  return { ideaId: row.ideaId, ideaOwnerId: row.idea?.ownerId ?? null, projectLive: Boolean(row.promoProjectId && row.promoProject && !row.promoProject.deletedAt) };
}

export function rowOwnerOnly(row: LinkRow): boolean {
  return isOwnerOnly(linkState(row));
}

/** One viewer's access to a loaded project. */
export function accessFor(viewer: ResearchVisibilityViewer, project: LinkRow & { ownerId: string; shares: readonly { email: string; permission: string }[] }): ProjectAccess {
  return projectAccess({
    ownerId: project.ownerId,
    viewerId: viewer.userId,
    viewerEmail: viewer.email,
    isAdmin: viewer.isAdmin,
    canWrite: viewer.canWrite,
    shares: project.shares,
    link: linkState(project),
    isSuperAdmin: viewer.isSuperAdmin,
    canOpenProject: viewer.canCalendar,
  });
}

/** A project in the viewer's current brand, with its shares and links, or null when it is missing or not theirs to see. */
export async function findVisibleProject(viewer: ResearchVisibilityViewer, projectId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(projectId)) return null;
  const project = await tenantDb(viewer.organizationId).researchProject.findFirst({
    where: { id: projectId, brandId: viewer.brandId, deletedAt: null },
    include: { shares: { orderBy: { createdAt: "asc" } }, ...LINK_SELECT_INCLUDE },
  });
  if (!project) return null;
  const access = accessFor(viewer, project);
  return access === "none" ? null : { project, access, ownerOnly: rowOwnerOnly(project) };
}

const LINK_SELECT_INCLUDE = { idea: { select: { ownerId: true } }, promoProject: { select: { deletedAt: true } } } as const;

/** Is this research project owner-only right now? (Brain, Usage and other readers that act for nobody.) */
export async function isResearchOwnerOnly(organizationId: string, projectId: string): Promise<boolean> {
  const row = await tenantDb(organizationId).researchProject.findFirst({ where: { id: projectId }, select: LINK_SELECT });
  return row ? rowOwnerOnly(row) : false;
}
