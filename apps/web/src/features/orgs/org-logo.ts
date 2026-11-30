import { platformTx } from "@pubcommand/db";

/**
 * Each organization's logo for the console: its own Organization logo (organization_branding,
 * console route /orgs/<org>/org-logo/<light|dark>) when it has one, else the logo of its first
 * brand (by name) that has one (/orgs/<org>/brand-logo/<brand>/<light|dark>). A logo made only for
 * dark backgrounds sits on the main color. Read with bypass_rls (platform code).
 */
export type OrgLogo = { src: string; background: string | null; alt: string };

export async function consoleOrgLogos(organizationIds: readonly string[]): Promise<Map<string, OrgLogo>> {
  const ids = [...new Set(organizationIds)];
  if (!ids.length) return new Map();
  const [own, brands, looks] = await platformTx((tx) =>
    Promise.all([
      tx.organizationBranding.findMany({
        where: { organizationId: { in: ids }, OR: [{ logoMime: { not: null } }, { logoOnDarkMime: { not: null } }] },
        select: { organizationId: true, logoMime: true, primaryColor: true, updatedAt: true, organization: { select: { name: true } } },
      }),
      tx.brand.findMany({ where: { organizationId: { in: ids } }, select: { id: true, name: true, organizationId: true }, orderBy: { name: "asc" } }),
      tx.pubBrandBranding.findMany({
        where: { organizationId: { in: ids }, OR: [{ logoMime: { not: null } }, { logoOnDarkMime: { not: null } }] },
        select: { brandId: true, logoMime: true, primaryColor: true, updatedAt: true },
      }),
    ]),
  );
  const lookFor = new Map(looks.map((look) => [look.brandId, look]));
  const out = new Map<string, OrgLogo>();
  const colorOf = (value: string | null) => (value && /^#[0-9a-f]{6}$/i.test(value) ? value : "#1f2a44");
  for (const row of own) {
    const slot = row.logoMime ? "light" : "dark";
    out.set(row.organizationId, {
      src: `/orgs/${row.organizationId}/org-logo/${slot}?v=${row.updatedAt.getTime()}`,
      background: slot === "dark" ? colorOf(row.primaryColor) : null,
      alt: `${row.organization.name} logo`,
    });
  }
  for (const brand of brands) {
    if (out.has(brand.organizationId)) continue;
    const look = lookFor.get(brand.id);
    if (!look) continue;
    const slot = look.logoMime ? "light" : "dark";
    const color = colorOf(look.primaryColor);
    out.set(brand.organizationId, {
      src: `/orgs/${brand.organizationId}/brand-logo/${brand.id}/${slot}?v=${look.updatedAt.getTime()}`,
      background: slot === "dark" ? color : null,
      alt: `${brand.name} logo`,
    });
  }
  return out;
}
