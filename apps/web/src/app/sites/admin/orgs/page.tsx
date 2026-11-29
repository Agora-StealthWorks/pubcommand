import { AGENT_EMAIL_DOMAIN, buildSiteUrl, isAlwaysOnModule, PLATFORM_PERMISSIONS, platformCan } from "@pubcommand/core";
import { entitledFromState, loadEntitlementStates, rawPrisma } from "@pubcommand/db";
import { OrganizationsList, type OrganizationListItem } from "@/components/organizations-console";
import Link from "next/link";
import { Flash } from "@/components/ui";
import { readSession, readStaff, rootDomain } from "@/lib/auth";
import { currentRequest } from "@/lib/request";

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
  const [states, request] = await Promise.all([loadEntitlementStates(rows.map((row) => row.id)), currentRequest()]);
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
      openUrl: buildSiteUrl({ rootDomain: root, requestHost: request.host, site: { kind: "org", slug: organization.slug }, pathname: "/" }),
    };
  });
  const tab = (active: boolean) =>
    `inline-flex min-h-11 items-center border-b-2 px-3 text-sm font-medium ${active ? "border-accent text-accent" : "border-transparent text-muted hover:text-ink"}`;
  return (
    <div>
      <Flash error={query.error} notice={query.notice} />
      <nav className="mb-4 flex gap-1 border-b border-line" aria-label="Filter organizations">
        <Link href="/orgs" className={tab(!showDeleted)}>Active</Link>
        <Link href="/orgs?show=deleted" className={tab(showDeleted)}>Deleted ({deletedCount})</Link>
      </nav>
      <OrganizationsList
        organizations={organizations}
        rootDomain={root}
        query={search}
        hiddenParams={showDeleted ? { show: "deleted" } : {}}
        canCreate={Boolean(staff && platformCan(staff.role, PLATFORM_PERMISSIONS.manageOrgs))}
      />
    </div>
  );
}
