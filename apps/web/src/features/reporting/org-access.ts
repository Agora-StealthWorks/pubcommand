import { brandProfile, can } from "@pubcommand/core";
import { getOrgContext } from "@/lib/org";
import { currentRequest } from "@/lib/request";

export type ReportingAccess = { ok: true; organizationId: string } | { ok: false; error: string };

/**
 * The Reporting app (organization side): the organization has the app and the person has reporting.read, on a
 * finance brand (health and general brands never see it). Every page, action and route calls this. What they then
 * read is only their own publications' rows (SalesFilters.orgId / pubSizeReport({ orgId })); Sources stay in the
 * console.
 */
export async function reportingAccess(slug?: string): Promise<ReportingAccess> {
  const request = await currentRequest();
  if (request.site.kind !== "org") return { ok: false, error: "Open Reporting from your organization." };
  const ctx = await getOrgContext(slug ?? request.site.slug);
  if (ctx.kind !== "ok") return { ok: false, error: "You are not signed in to this organization." };
  if (!ctx.subject.entitledModuleIds.includes("reporting")) return { ok: false, error: "Reporting is turned off for this organization." };
  if (!can(ctx.subject, "reporting.read", ctx.scope)) return { ok: false, error: "You do not have access to Reporting." };
  if (ctx.brand && brandProfile(ctx.brand).niche !== "finance") return { ok: false, error: `Reporting is for finance brands. ${ctx.brand.name} is not set up as one.` };
  return { ok: true, organizationId: ctx.resolved.id };
}
