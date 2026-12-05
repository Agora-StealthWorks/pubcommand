import { can } from "@pubcommand/core";
import { appendPlatformAudit, tenantDb } from "@pubcommand/db";
import { readAgentPassFromRequest, readStaff, staffReady } from "@/lib/auth";
import { getOrgContext } from "@/lib/org";
import { currentRequest } from "@/lib/request";
import { canEdit, canManage, canView, type ProjectAccess } from "../../../../../modules/research/access";
import { findVisibleProject, type ResearchVisibilityViewer } from "./visibility";

export type ResearchViewer = ResearchVisibilityViewer & {
  brand: { id: string; name: string; niche: string | null; audience: string | null; complianceNotes: string | null };
  actorId: string;
  /** May use Big Ideas (Copy tools on, copy-tools.read): the Big idea picker lists the person's own ideas. */
  canIdeas: boolean;
  /** May make Content Aggregator feeds (the app is on and aggregator.write): step 2 of a new project offers one. */
  canAggregator: boolean;
  origin: string;
};

export type ResearchContext = { ok: true; viewer: ResearchViewer } | { ok: false; error: string; status: 403 | 404 };

/**
 * Every page, action and route starts here: the org must be entitled to
 * `research`, the viewer needs research.read (and research.write to change
 * anything), and there must be a current brand.
 */
export async function researchContext(slug?: string): Promise<ResearchContext> {
  const request = await currentRequest();
  if (request.site.kind !== "org") return { ok: false, error: "Open Research Extractor from your organization.", status: 404 };
  const ctx = await getOrgContext(slug ?? request.site.slug);
  if (ctx.kind !== "ok") return { ok: false, error: "You are not signed in to this organization.", status: 404 };
  if (!ctx.subject.entitledModuleIds.includes("research")) return { ok: false, error: "Research Extractor is turned off for this organization.", status: 403 };
  if (!can(ctx.subject, "research.read", ctx.scope)) return { ok: false, error: "You do not have access to Research Extractor.", status: 403 };
  if (!ctx.brand) return { ok: false, error: "Add a brand in Settings first.", status: 403 };
  const membership = await tenantDb(ctx.resolved.id).membership.findFirst({
    where: { userId: ctx.effectiveUserId },
    select: { user: { select: { email: true } } },
  });
  // A platform super admin may read owner-only research (as for Big Ideas); never while acting as a member or as an agent.
  const agent = await readAgentPassFromRequest();
  const staff = !agent && !ctx.impersonatingHere ? await readStaff(ctx.auth.user.id) : null;
  const entitled = (id: string) => ctx.subject.entitledModuleIds.includes(id);
  return {
    ok: true,
    viewer: {
      organizationId: ctx.resolved.id,
      brandId: ctx.brand.id,
      brand: ctx.brand,
      userId: ctx.effectiveUserId,
      actorId: ctx.auth.user.id,
      email: membership?.user.email ?? ctx.auth.user.email,
      isAdmin: can(ctx.subject, "settings.manage", ctx.scope),
      canWrite: can(ctx.subject, "research.write", ctx.scope),
      isSuperAdmin: staff?.role === "SUPER_ADMIN" && staffReady(staff, ctx.auth.session),
      canCalendar: entitled("editorial") && can(ctx.subject, "editorial.read", ctx.scope),
      canIdeas: entitled("copy-tools") && can(ctx.subject, "copy-tools.read", ctx.scope),
      canAggregator: entitled("aggregator") && can(ctx.subject, "aggregator.write", ctx.scope),
      origin: request.origin,
    },
  };
}

export type LoadedProject = NonNullable<Awaited<ReturnType<typeof findVisibleProject>>>["project"];

/** Load a project in the current brand with the viewer's access, or null when they may not see it. */
export async function projectFor(
  viewer: ResearchViewer,
  projectId: string,
): Promise<{ project: LoadedProject; access: ProjectAccess; ownerOnly: boolean; superAdminView: boolean } | null> {
  const found = await findVisibleProject(viewer, projectId);
  // A super admin reading someone's owner-only research (page, export, agent route): logged on the platform, ids only.
  if (found?.superAdminView) await auditSuperAdminViews(viewer, [found.project.id]);
  return found;
}

export async function auditSuperAdminViews(viewer: ResearchViewer, projectIds: string[]): Promise<void> {
  for (const id of projectIds) {
    await appendPlatformAudit({ actorId: viewer.actorId, action: "research_project.viewed", targetType: "research_project", targetId: id, metadata: { organizationId: viewer.organizationId, ownerOnly: true } });
  }
}

export { canEdit, canManage, canView };
