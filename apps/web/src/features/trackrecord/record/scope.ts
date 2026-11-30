import { brandProfile } from "@pubcommand/core";
import { rawPrisma } from "@pubcommand/db";

/**
 * Track Record is for finance brands only. Health and general brands are left out everywhere: the organization
 * pages (trackAccess), the hourly sync (trackJobBrands), and here for the console, its bulk actions and the Wiki.
 */
export async function trackRecordBrandIds(): Promise<Set<string>> {
  const brands = await rawPrisma().brand.findMany({ select: { id: true, name: true, niche: true } });
  return new Set(brands.filter((b) => brandProfile(b).niche === "finance").map((b) => b.id));
}

export function isTrackRecordBrand(brand: { name: string; niche?: string | null }): boolean {
  return brandProfile(brand).niche === "finance";
}
