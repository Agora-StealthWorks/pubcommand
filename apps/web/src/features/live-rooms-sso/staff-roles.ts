import { rawPrisma } from "@pubcommand/db";
import { isChatroomRole } from "./roles";
import type { StaffRole } from "./token";

export type OrganizationStaffRoles = { organizationId: string; role: StaffRole["role"]; label: string; brandRefs: string[] };

/**
 * A person's Live Rooms chat roles: one entry per ACTIVE membership whose chat role is not "none", in an
 * organization that is neither deleted nor suspended. A membership tied to one brand (`brandId`) covers
 * that brand only; otherwise every brand of the organization. Brand refs are organization `brands` ids
 * (the same id as the registry brand: one brand, one id).
 */
export async function loadStaffRoles(userId: string): Promise<OrganizationStaffRoles[]> {
  const memberships = await rawPrisma().membership.findMany({
    where: {
      userId,
      status: "ACTIVE",
      chatroomRole: { not: "none" },
      organization: { deletedAt: null, suspendedAt: null },
    },
    select: { organizationId: true, brandId: true, chatroomRole: true, chatroomLabel: true },
  });
  const usable = memberships.filter((membership) => isChatroomRole(membership.chatroomRole) && membership.chatroomRole !== "none");
  if (usable.length === 0) return [];
  const brands = await rawPrisma().brand.findMany({
    where: { organizationId: { in: [...new Set(usable.map((membership) => membership.organizationId))] } },
    select: { id: true, organizationId: true },
    orderBy: { createdAt: "asc" },
  });
  const result: OrganizationStaffRoles[] = [];
  for (const membership of usable) {
    const own = brands.filter((brand) => brand.organizationId === membership.organizationId).map((brand) => brand.id);
    const brandRefs = membership.brandId ? own.filter((id) => id === membership.brandId) : own;
    if (brandRefs.length === 0) continue;
    result.push({ organizationId: membership.organizationId, role: membership.chatroomRole as StaffRole["role"], label: membership.chatroomLabel, brandRefs });
  }
  return result;
}

export function flattenStaffRoles(entries: OrganizationStaffRoles[]): StaffRole[] {
  return entries.flatMap((entry) => entry.brandRefs.map((brandRef) => (entry.label ? { brandRef, role: entry.role, label: entry.label.slice(0, 24) } : { brandRef, role: entry.role })));
}
