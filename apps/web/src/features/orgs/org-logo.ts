import { platformTx } from "@pubcommand/db";

/**
 * Each organization's logo for the console: the logo of its first brand (by name) that has one,
 * on its main color when only a logo for dark backgrounds exists. Served to staff by the console
 * route /orgs/<org>/brand-logo/<brand>/<light|dark>. Read with bypass_rls (platform code).
 */
export type OrgLogo = { src: string; background: string | null; alt: string };

export async function consoleOrgLogos(organizationIds: readonly string[]): Promise<Map<string, OrgLogo>> {
  const ids = [...new Set(organizationIds)];
  if (!ids.length) return new Map();
  const [brands, looks] = await platformTx((tx) =>
    Promise.all([
      tx.brand.findMany({ where: { organizationId: { in: ids } }, select: { id: true, name: true, organizationId: true }, orderBy: { name: "asc" } }),
      tx.pubBrandBranding.findMany({
        where: { organizationId: { in: ids }, OR: [{ logoMime: { not: null } }, { logoOnDarkMime: { not: null } }] },
        select: { brandId: true, logoMime: true, primaryColor: true, updatedAt: true },
      }),
    ]),
  );
  const lookFor = new Map(looks.map((look) => [look.brandId, look]));
  const out = new Map<string, OrgLogo>();
  for (const brand of brands) {
    if (out.has(brand.organizationId)) continue;
    const look = lookFor.get(brand.id);
    if (!look) continue;
    const slot = look.logoMime ? "light" : "dark";
    const color = look.primaryColor && /^#[0-9a-f]{6}$/i.test(look.primaryColor) ? look.primaryColor : "#1f2a44";
    out.set(brand.organizationId, {
      src: `/orgs/${brand.organizationId}/brand-logo/${brand.id}/${slot}?v=${look.updatedAt.getTime()}`,
      background: slot === "dark" ? color : null,
      alt: `${brand.name} logo`,
    });
  }
  return out;
}
