import { AGENT_EMAIL_DOMAIN, buildSiteUrl, isAlwaysOnModule, PLATFORM_PERMISSIONS, platformCan } from "@pubcommand/core";
import { entitledFromState, loadEntitlementStates, rawPrisma } from "@pubcommand/db";
import { OrganizationsList, type OrganizationListItem } from "@/components/organizations-console";
import { SubTabs } from "@/components/sub-tabs";
import { Flash } from "@/components/ui";
import { readSession, readStaff, rootDomain } from "@/lib/auth";
import { currentRequest } from "@/lib/request";
import { consoleOrgLogos } from "@/features/orgs/org-logo";

export const metadata = { title: "Organizations" };

export default async function OrgsPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string; show?: string; q?: string }> }) {
  const query = await searchParams;
  const showDeleted = query.show === "deleted";
  const search = query.q?.trim().slice(0, 80) ?? "";
  const auth = await readSession();
  const staff = auth.user ? await readStaff(auth.user.id) : null;
  const deletedCount = await rawPrisma().organization.count({ where: { deletedAt: { not: null } } });
  const rows = await rawPrisma().organization.findMany({
    where: {
      deletedAt: showDeleted ? { not: null } : null,
      ...(search
        ? { OR: [{ name: { contains: search, mode: "insensitive" as const } }, { slug: { contains: search.toLowerCase() } }] }
        : {}),
    },
    include: {
      plan: true,
      memberships: { select: { status: true }, where: { user: { email: { not: { endsWith: `@${AGENT_EMAIL_DOMAIN}` } } } } },
      _count: { select: { brands: true, workspaces: true } },
    },
    orderBy: { name: "asc" },
  });
  const [states, request, logos] = await Promise.all([loadEntitlementStates(rows.map((row) => row.id)), currentRequest(), consoleOrgLogos(rows.map((row) => row.id))]);
  const root = rootDomain();
  const organizations: OrganizationListItem[] = rows.map((organization) => {
    const seats = organization.memberships.filter((member) => member.status === "ACTIVE" || member.status === "INVITED").length;
    const state = states.get(organization.id);
    return {
      id: organization.id,
      name: organization.name,
      slug: organization.slug,
      planId: organization.planId,
      planName: organization.plan.name,
      seatsUsed: seats,
      seatLimit: organization.seatLimit,
      brands: organization._count.brands,
      workspaces: organization._count.workspaces,
      suspended: Boolean(organization.suspendedAt),
      deleted: Boolean(organization.deletedAt),
      members: seats,
      appsEnabled: state ? entitledFromState(state).filter((moduleId) => !isAlwaysOnModule(moduleId)).length : 0,
      createdAt: organization.createdAt.toISOString(),
      logo: logos.get(organization.id) ?? null,
      openUrl: buildSiteUrl({ rootDomain: root, requestHost: request.host, site: { kind: "org", slug: organization.slug }, pathname: "/" }),
    };
  });
  return (
    <div>
      <Flash error={query.error} notice={query.notice} />
      <OrganizationsList
        organizations={organizations}
        rootDomain={root}
        query={search}
        hiddenParams={showDeleted ? { show: "deleted" } : {}}
        canCreate={Boolean(staff && platformCan(staff.role, PLATFORM_PERMISSIONS.manageOrgs))}
        tabs={
          <SubTabs
            tabs={[
              { id: "active", href: "/orgs", label: "Active" },
              { id: "deleted", href: "/orgs?show=deleted", label: `Deleted (${deletedCount})` },
            ]}
            active={showDeleted ? "deleted" : "active"}
          />
        }
      />
    </div>
  );
}
