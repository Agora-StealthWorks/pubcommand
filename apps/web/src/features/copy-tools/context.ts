import { can } from "@pubcommand/core";
import { tenantDb } from "@pubcommand/db";
import { getOrgContext } from "@/lib/org";
import { currentRequest } from "@/lib/request";

export type CopyViewer = {
  organizationId: string;
  organizationSlug: string;
  brandId: string;
  brand: { id: string; name: string };
  /** The person (the impersonated member when staff act as one). Ideas and unsent platforms are theirs. */
  userId: string;
  /** Who acts, for the audit log. */
  actorId: string;
  name: string;
  email: string;
  canWrite: boolean;
  /** Set the copy platform email and recipients for this brand. */
  canSettings: boolean;
  /** Research Extractor is on and this person may open it. */
  canResearch: boolean;
  canResearchWrite: boolean;
  origin: string;
};

export type CopyContext = { ok: true; viewer: CopyViewer } | { ok: false; error: string; status: 403 | 404 };

/**
 * Every Copy tools page, action and route starts here: the organization must have Copy tools, the person needs
 * copy-tools.read (copy-tools.write to change anything), and there must be a current brand.
 */
export async function copyToolsContext(slug?: string): Promise<CopyContext> {
  const request = await currentRequest();
  if (request.site.kind !== "org") return { ok: false, error: "Open Copy tools from your organization.", status: 404 };
  const ctx = await getOrgContext(slug ?? request.site.slug);
  if (ctx.kind !== "ok") return { ok: false, error: "You are not signed in to this organization.", status: 404 };
  if (!ctx.subject.entitledModuleIds.includes("copy-tools")) return { ok: false, error: "Copy tools is turned off for this organization.", status: 403 };
  if (!can(ctx.subject, "copy-tools.read", ctx.scope)) return { ok: false, error: "You do not have access to Copy tools.", status: 403 };
  if (!ctx.brand) return { ok: false, error: "Add a brand in Settings first.", status: 403 };
  const membership = await tenantDb(ctx.resolved.id).membership.findFirst({
    where: { userId: ctx.effectiveUserId },
    select: { user: { select: { email: true, name: true } } },
  });
  const research = ctx.subject.entitledModuleIds.includes("research");
  return {
    ok: true,
    viewer: {
      organizationId: ctx.resolved.id,
      organizationSlug: ctx.resolved.slug,
      brandId: ctx.brand.id,
      brand: { id: ctx.brand.id, name: ctx.brand.name },
      userId: ctx.effectiveUserId,
      actorId: ctx.auth.user.id,
      name: membership?.user.name || membership?.user.email || ctx.auth.user.email,
      email: membership?.user.email ?? ctx.auth.user.email,
      canWrite: can(ctx.subject, "copy-tools.write", ctx.scope),
      canSettings: can(ctx.subject, "copy-tools.settings", ctx.scope),
      canResearch: research && can(ctx.subject, "research.read", ctx.scope),
      canResearchWrite: research && can(ctx.subject, "research.write", ctx.scope),
      origin: request.origin,
    },
  };
}
