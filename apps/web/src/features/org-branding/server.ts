import { tenantDb } from "@pubcommand/db";
import { redirect } from "next/navigation";
import { normalizeHex } from "../../../../../modules/pubsetup/fields";
import { logoColumns, storedLogos } from "../pubsetup/logo-upload";

/**
 * The organization's own branding (organization_branding): its logo for light and dark
 * backgrounds and its main color, separate from its brands' branding. Shown on the Home cards and
 * on the organization's sign-in page. Edited in Settings → General (organization admins) and in the
 * console (Organizations → an organization → Branding).
 */

export type OrgBrandingSummary = { hasLight: boolean; hasDark: boolean; primaryColor: string | null; version: number };

const LOGO_SELECT = { logoData: true, logoMime: true, logoFilename: true, logoOnDarkData: true, logoOnDarkMime: true, logoOnDarkFilename: true } as const;

/** What the organization has set (no image bytes), or null when nothing is set. */
export async function orgBrandingSummary(organizationId: string): Promise<OrgBrandingSummary | null> {
  const row = await tenantDb(organizationId).organizationBranding.findFirst({ select: { logoMime: true, logoOnDarkMime: true, primaryColor: true, updatedAt: true } });
  if (!row || (!row.logoMime && !row.logoOnDarkMime && !row.primaryColor)) return null;
  return {
    hasLight: Boolean(row.logoMime),
    hasDark: Boolean(row.logoOnDarkMime),
    primaryColor: row.primaryColor && /^#[0-9a-f]{6}$/i.test(row.primaryColor) ? row.primaryColor : null,
    version: row.updatedAt.getTime(),
  };
}

/** One logo's bytes. slot "auto" = the light-background logo, else the dark-background one. */
export async function orgLogo(organizationId: string, slot: "light" | "dark" | "auto"): Promise<{ data: Uint8Array; mime: string } | null> {
  const row = await tenantDb(organizationId).organizationBranding.findFirst({ select: { logoData: true, logoMime: true, logoOnDarkData: true, logoOnDarkMime: true } });
  if (!row) return null;
  const light = row.logoData && row.logoMime ? { data: row.logoData, mime: row.logoMime } : null;
  const dark = row.logoOnDarkData && row.logoOnDarkMime ? { data: row.logoOnDarkData, mime: row.logoOnDarkMime } : null;
  return slot === "light" ? light : slot === "dark" ? dark : (light ?? dark);
}

/** Response headers for a logo (SVG uploads must never run script). */
export function logoResponse(image: { data: Uint8Array; mime: string }, cache = "private, max-age=300"): Response {
  return new Response(Buffer.from(image.data), {
    headers: {
      "content-type": image.mime,
      "cache-control": cache,
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    },
  });
}

/**
 * Saves the organization branding form (logo / logoLight / logoDark, remove-logoLight,
 * remove-logoDark, primaryColor). `back` is a path without query; errors redirect there with ?error=.
 * Returns what changed (for the audit row) and a note on where an auto-sorted logo went.
 */
export async function saveOrgBranding(organizationId: string, formData: FormData, back: string, actorId: string): Promise<{ logos: boolean; color: boolean; note: string | null }> {
  const typed = String(formData.get("primaryColor") ?? "").trim();
  const color = typed ? normalizeHex(typed) : null;
  if (typed && !color) redirect(`${back}?error=${encodeURIComponent("Pick a color like #1f2a44.")}`);
  const db = tenantDb(organizationId);
  const existing = await db.organizationBranding.findFirst({ select: { organizationId: true, primaryColor: true } });
  const logos = await logoColumns(formData, back, async () => storedLogos(await db.organizationBranding.findFirst({ select: LOGO_SELECT })));
  const { logoSorted: _sorted, ...logoData } = logos.data;
  const data = { ...logoData, primaryColor: color, updatedById: actorId };
  if (existing) await db.organizationBranding.updateMany({ where: {}, data });
  else {
    // Two first saves at once: the second create hits the primary key, so it updates instead.
    await db.organizationBranding.create({ data: { organizationId, ...data } }).catch(async (error: unknown) => {
      if ((error as { code?: string } | null)?.code !== "P2002") throw error;
      await db.organizationBranding.updateMany({ where: {}, data });
    });
  }
  return { logos: Object.keys(logoData).length > 0, color: (existing?.primaryColor ?? null) !== color, note: logos.note };
}
