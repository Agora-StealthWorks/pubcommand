import { tenantDb } from "@pubcommand/db";
import { memberIdsOf } from "../../../../../modules/rooms/badges";

/**
 * The brand's website members (web_members of the brand's sites), for MANUAL badges. Webinar Rooms
 * knows a signed-in member as "m:<member id>", so a badge stores these ids. Emails are for the
 * staff screen only: never in audit metadata, links or Webinar Rooms.
 */
export type BadgeMember = { id: string; name: string; email: string; site: string };

async function brandSites(organizationId: string, brandId: string) {
  return tenantDb(organizationId).webSite.findMany({ where: { brandId, deletedAt: null }, select: { id: true, name: true } });
}

function toMember(m: { id: string; name: string; displayName: string; email: string; siteId: string }, siteName: Map<string, string>): BadgeMember {
  return { id: m.id, name: m.displayName || m.name || m.email, email: m.email, site: siteName.get(m.siteId) ?? "" };
}

const select = { id: true, name: true, displayName: true, email: true, siteId: true } as const;

/** These ids, kept only when they are members of this brand's sites. */
export async function brandMembersById(organizationId: string, brandId: string, ids: readonly string[]): Promise<BadgeMember[]> {
  const wanted = memberIdsOf(ids);
  if (!wanted.length) return [];
  const sites = await brandSites(organizationId, brandId);
  if (!sites.length) return [];
  const siteName = new Map(sites.map((s) => [s.id, s.name]));
  const rows = await tenantDb(organizationId).webMember.findMany({ where: { id: { in: wanted }, siteId: { in: sites.map((s) => s.id) } }, select, orderBy: { name: "asc" } });
  return rows.map((m) => toMember(m, siteName));
}

/** Up to 25 of the brand's members whose name, public name or email holds the search. */
export async function searchBrandMembers(organizationId: string, brandId: string, search: string): Promise<BadgeMember[]> {
  const q = search.trim().slice(0, 120);
  if (q.length < 2) return [];
  const sites = await brandSites(organizationId, brandId);
  if (!sites.length) return [];
  const siteName = new Map(sites.map((s) => [s.id, s.name]));
  const rows = await tenantDb(organizationId).webMember.findMany({
    where: {
      siteId: { in: sites.map((s) => s.id) },
      OR: [{ name: { contains: q, mode: "insensitive" } }, { displayName: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }],
    },
    select,
    orderBy: { name: "asc" },
    take: 25,
  });
  return rows.map((m) => toMember(m, siteName));
}
