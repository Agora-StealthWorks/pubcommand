import { can } from "@pubcommand/core";
import { appendOrgAudit, appendPlatformAudit } from "@pubcommand/db";
import { redirect } from "next/navigation";
import { getOrgContext } from "@/lib/org";
import { currentRequest } from "@/lib/request";

/**
 * Guard for an organization server action: the signed-in member must pass `can()` for the
 * permission in this organization. Shared by the org server action files (not itself an action).
 */
export async function orgMutation(permission: string) {
  const request = await currentRequest();
  if (request.site.kind !== "org") redirect("/?error=Choose an organization.");
  const ctx = await getOrgContext(request.site.slug);
  if (ctx.kind === "anonymous") redirect(`/login?next=${encodeURIComponent(request.pathname)}`);
  if (ctx.kind !== "ok") redirect("/?error=You do not have access to that organization.");
  if (!can(ctx.subject, permission, { organizationId: ctx.resolved.id, brandId: ctx.scope.brandId ?? null })) {
    redirect(`${request.pathname}?error=${encodeURIComponent("You do not have permission.")}`);
  }
  return ctx;
}

export type OrgMutationContext = Awaited<ReturnType<typeof orgMutation>>;

/** Organization audit entry (and a platform one while staff are impersonating). */
export async function orgAudit(ctx: OrgMutationContext, action: string, targetType: string, targetId?: string, metadata?: Record<string, string>) {
  const actorId = ctx.auth.user.id;
  await appendOrgAudit(ctx.resolved.id, {
    actorId,
    action,
    targetType,
    targetId,
    metadata: { ...metadata, ...(ctx.impersonatingHere ? { impersonatedUserId: ctx.impersonatingHere.targetUserId } : {}) },
  });
  if (ctx.impersonatingHere) {
    await appendPlatformAudit({
      actorId,
      action,
      targetType,
      targetId,
      metadata: { organizationId: ctx.resolved.id, impersonatedUserId: ctx.impersonatingHere.targetUserId, ...(metadata ?? {}) },
    });
  }
}
