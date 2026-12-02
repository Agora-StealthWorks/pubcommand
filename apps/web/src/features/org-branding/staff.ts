import { appendOrgAudit, appendPlatformAudit, syncBrandLook, tenantDb } from "@pubcommand/db";
import { after } from "next/server";
import { normalizeHex } from "../../../../../modules/pubsetup/fields";
import { logoColumns, storedLogos } from "../pubsetup/logo-upload";
import { refreshAllPublications } from "../pubsetup/teach";
import { notifyBrandSites } from "../websites/api";
import { saveOrgBranding } from "./server";

/**
 * Logos and main colors PubCommand staff set for an organization from the console (Organizations →
 * an organization → Organization logo / Branding), shared by the console's server actions and
 * platform AI agents with "Can make admin changes" (features/agents/console-tools.ts). The form
 * fields are the console form's (logo, logoLight, logoDark, remove-logoLight, remove-logoDark,
 * swap-logos, primaryColor). Upload problems redirect to `back` with ?error=, like the console.
 * `via` (e.g. the agent and its reason) goes into the platform audit row.
 */

type Via = Record<string, string>;

/** The organization's own logo and color. */
export async function saveOrganizationBrandingAsStaff(input: { organizationId: string; formData: FormData; back: string; actorId: string; via?: Via }) {
  const result = await saveOrgBranding(input.organizationId, input.formData, input.back, input.actorId);
  await appendPlatformAudit({ actorId: input.actorId, action: "organization.branding", targetType: "organization_branding", targetId: input.organizationId, metadata: { organizationId: input.organizationId, logos: result.logos, color: result.color, ...(input.via ?? {}) } });
  await appendOrgAudit(input.organizationId, { actorId: input.actorId, action: "settings.branding.updated", targetType: "organization_branding", targetId: input.organizationId, metadata: { logos: result.logos, color: result.color, by: "PubCommand staff" } });
  return result;
}

/**
 * A brand's logos and color (pub_brand_branding, the same as the organization's Settings → Brands →
 * Brand defaults). Returns null when the color is not a color. Form themes, Mini-Blogs, publications
 * and the brand's websites that follow the brand look are refreshed.
 */
export async function saveBrandBrandingAsStaff(input: { organizationId: string; brandId: string; formData: FormData; back: string; actorId: string; via?: Via }): Promise<{ logos: boolean; color: boolean; note: string | null } | null> {
  const { organizationId, brandId, formData, actorId } = input;
  const typed = String(formData.get("primaryColor") ?? "").trim();
  // Same rule as Settings → Brands → Brand defaults: stored as lowercase #rrggbb.
  const color = typed ? normalizeHex(typed) : null;
  if (typed && !color) return null;
  const db = tenantDb(organizationId);
  const logoSelect = { logoData: true, logoMime: true, logoFilename: true, logoOnDarkData: true, logoOnDarkMime: true, logoOnDarkFilename: true } as const;
  const logos = await logoColumns(formData, input.back, async () => storedLogos(await db.pubBrandBranding.findFirst({ where: { brandId }, select: logoSelect })));
  const data = { ...logos.data, primaryColor: color || null, updatedById: actorId };
  const existing = await db.pubBrandBranding.findFirst({ where: { brandId }, select: { id: true, primaryColor: true } });
  if (existing) await db.pubBrandBranding.updateMany({ where: { id: existing.id }, data });
  else await db.pubBrandBranding.create({ data: { organizationId, brandId, ...data } });
  const changed = { logos: Object.keys(logos.data).some((key) => key !== "logoSorted"), color: (existing?.primaryColor ?? null) !== color };
  await appendPlatformAudit({ actorId, action: "organization.brand.branding", targetType: "brand", targetId: brandId, metadata: { organizationId, ...changed, ...(input.via ?? {}) } });
  await appendOrgAudit(organizationId, { actorId, action: "pubsetup.brand.branding", targetType: "brand", targetId: brandId, metadata: { ...changed, by: "PubCommand staff" } });
  // Form themes and Mini-Blogs that follow the brand look pick up the new logo and color.
  await syncBrandLook(organizationId, brandId).catch((error: unknown) => console.error("[console] brand look sync failed", error));
  // Like the organization's own Brand defaults save: publications' branding and the brand's websites follow.
  const follow = async () => {
    await refreshAllPublications({ organizationId, brandId, actorId });
    await notifyBrandSites(organizationId, brandId);
  };
  try {
    after(follow);
  } catch {
    // Outside a request (scripts, tests): run it now.
    await follow().catch((error: unknown) => console.error("[console] brand follow-up failed", error));
  }
  return { ...changed, note: logos.note };
}
