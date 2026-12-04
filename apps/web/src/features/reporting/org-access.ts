import { brandProfile, can } from "@pubcommand/core";
import { getOrgContext } from "@/lib/org";
import { currentRequest } from "@/lib/request";
import { marketOfNiche, type MarketKey } from "./view-options";

/** The start of the refusal for a brand that is neither finance nor health (Calendar send stats point to Settings → Brands). */
export const NOT_FINANCE_OR_HEALTH = "Reporting is for finance and health brands.";

export type ReportingAccess = { ok: true; organizationId: string; market: MarketKey } | { ok: false; error: string };

/**
 * The Reporting app (organization side): the organization has the app and the person has reporting.read, on a
 * finance or health brand (general brands never see it). Sales opens on the brand's market (Financial or Health),
 * with All and the other market one click away (Stephen, 2026-12-03). Every page, action and route calls this. Sales shows
 * every organization's sales, like the console; Pub Size shows the organization's own publications by default with
 * an "All" toggle (Stephen, 2026-12-02). Sources stay in the console.
 */
export async function reportingAccess(slug?: string): Promise<ReportingAccess> {
  const request = await currentRequest();
  if (request.site.kind !== "org") return { ok: false, error: "Open Reporting from your organization." };
  const ctx = await getOrgContext(slug ?? request.site.slug);
  if (ctx.kind !== "ok") return { ok: false, error: "You are not signed in to this organization." };
  if (!ctx.subject.entitledModuleIds.includes("reporting")) return { ok: false, error: "Reporting is turned off for this organization." };
  if (!can(ctx.subject, "reporting.read", ctx.scope)) return { ok: false, error: "You do not have access to Reporting." };
  const niche = ctx.brand ? brandProfile(ctx.brand).niche : null;
  if (ctx.brand && niche !== "finance" && niche !== "health") return { ok: false, error: `${NOT_FINANCE_OR_HEALTH} ${ctx.brand.name} is not set up as either.` };
  return { ok: true, organizationId: ctx.resolved.id, market: marketOfNiche(niche) };
}
