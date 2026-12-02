import { PLATFORM_PERMISSIONS, PLATFORM_STAFF_MANAGER_EMAIL, agentPlatformLabel, canManagePlatformStaff, defaultMemberRoleId, platformCan } from "@pubcommand/core";
import { platformTx, rawPrisma, type Prisma } from "@pubcommand/db";
import Link from "next/link";
import { SubTabs } from "@/components/sub-tabs";
import { TableScroll } from "@/components/table-scroll";
import { UsersList, type UserListRow } from "@/components/users-console";
import { Denied, Flash, PageHeader } from "@/components/ui";
import { readSession, readStaff, staffTwoFactorRequired } from "@/lib/auth";
import { inviteStaff, inviteUsersToOrganization, saveUserStaff } from "@/server/platform-actions";

export const metadata = { title: "Users" };

/** Admin → Users: every account and every staff member in one table (the old Staff page lives here as "Staff only"). */
export default async function PlatformUsersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; staff?: string; disabled?: string; tab?: string; error?: string; notice?: string }>;
}) {
  const params = await searchParams;
  const query = params.q?.trim().slice(0, 80) ?? "";
  const staffOnly = params.staff === "1";
  const disabledOnly = params.disabled === "1";
  const auth = await readSession();
  const staff = auth.user ? await readStaff(auth.user.id) : null;
  if (!auth.user || !staff) return <Denied title="Platform staff only" />;
  const canView = platformCan(staff.role, PLATFORM_PERMISSIONS.viewUsers);
  const canManageStaff = canManagePlatformStaff({ email: auth.user.email, role: staff.role });
  // People who may only manage staff (not view users) still see the staff list, as on the old Staff page.
  if (!canView && !platformCan(staff.role, PLATFORM_PERMISSIONS.manageStaff)) return <Denied title="Platform staff only" />;
  const onlyStaff = staffOnly || !canView;
  // AI agents have their own user rows; they get their own tab instead of mixing in with people.
  const agents = canView ? await loadAgents(query) : [];
  const agentUserIds = canView ? await platformTx((tx) => tx.aiAgent.findMany({ select: { userId: true } })).then((rows) => rows.map((row) => row.userId)) : [];
  const tab = canView && params.tab === "agents" ? "agents" : "people";
  const tabs = canView
    ? [
        { id: "people", label: "People", href: "/users" },
        { id: "agents", label: `AI agents (${agentUserIds.length})`, href: "/users?tab=agents" },
      ]
    : [];

  const and: Prisma.UserWhereInput[] = agentUserIds.length ? [{ id: { notIn: agentUserIds } }] : [];
  if (query) {
    and.push({
      OR: [
        { email: { contains: query, mode: "insensitive" } },
        { name: { contains: query, mode: "insensitive" } },
        { memberships: { some: { organization: { name: { contains: query, mode: "insensitive" } } } } },
      ],
    });
  }
  if (onlyStaff) and.push({ staff: { is: { disabledAt: null } } });
  // Deleted accounts (scrubbed) leave the list and the count; "Disabled or deleted" still finds them.
  if (disabledOnly) and.push({ OR: [{ disabledAt: { not: null } }, { deletedAt: { not: null } }] });
  else and.push({ deletedAt: null });

  const users = await rawPrisma().user.findMany({
    where: and.length ? { AND: and } : undefined,
    include: {
      staff: true,
      // Only the version stamp for the picture URL; the image bytes stay in the database.
      avatar: { select: { updatedAt: true } },
      sessions: { select: { lastActiveAt: true }, orderBy: { lastActiveAt: "desc" }, take: 1 },
      memberships: {
        where: { status: { not: "DISABLED" } },
        orderBy: { createdAt: "asc" },
        select: { organization: { select: { name: true } }, role: { select: { name: true } } },
      },
    },
    orderBy: { email: "asc" },
    take: 500,
  });
  // "Invite people to an organization": every live organization and its roles, default member role first.
  const canInviteToOrgs = platformCan(staff.role, PLATFORM_PERMISSIONS.manageOrgs);
  const organizationChoices = canInviteToOrgs && tab === "people"
    ? (
        await rawPrisma().organization.findMany({
          where: { deletedAt: null },
          select: { id: true, name: true, roles: { select: { id: true, name: true, slug: true }, orderBy: { name: "asc" } } },
          orderBy: { name: "asc" },
        })
      ).flatMap((organization) => {
        const first = defaultMemberRoleId(organization.roles);
        return [...organization.roles]
          .sort((a, b) => Number(b.id === first) - Number(a.id === first))
          .map((role) => ({ value: `${organization.id}|${role.id}`, label: `${organization.name} · ${role.name}` }));
      })
    : [];
  const rows: UserListRow[] = users.map((user) => {
    const activeStaff = user.staff && !user.staff.disabledAt ? user.staff : null;
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      disabled: Boolean(user.disabledAt),
      deleted: Boolean(user.deletedAt),
      staffRole: activeStaff?.role ?? null,
      organizations: user.memberships.map((membership) => ({ name: membership.organization.name, role: membership.role.name })),
      avatarVersion: user.avatar ? user.avatar.updatedAt.getTime() : null,
      lastActiveAt: user.sessions[0]?.lastActiveAt.toISOString() ?? null,
    };
  });
  return (
    <div>
      <PageHeader
        title="Users"
        description={`Every account, including PubCommand staff. AI agents are on their own tab. Open one to edit it. ${PLATFORM_STAFF_MANAGER_EMAIL} and admins can add staff or change staff roles; admins cannot make, change or remove super admins.`}
      />
      <Flash error={params.error} notice={params.notice} />
      {tabs.length ? <SubTabs tabs={tabs} active={tab} /> : null}
      {tab === "agents" ? <AgentsTable agents={agents} query={query} /> : null}
      {tab === "agents" ? null : (
      <UsersList
        users={rows}
        filter={{ query, staffOnly: onlyStaff, disabledOnly }}
        viewerId={auth.user.id}
        viewerRole={staff.role}
        canManageStaff={canManageStaff}
        staffTwoFactor={staffTwoFactorRequired()}
        actions={{
          ...(canManageStaff ? { saveStaff: saveUserStaff, inviteStaff } : {}),
          ...(canInviteToOrgs ? { inviteToOrganization: inviteUsersToOrganization } : {}),
        }}
        organizationChoices={organizationChoices}
      />
      )}
      {tab === "people" && users.length === 500 ? <p className="mt-2 text-xs text-muted">Showing the first 500. Search to narrow the list.</p> : null}
    </div>
  );
}

type AgentRow = { id: string; userId: string; name: string; platform: string; scope: string; organization: string; owner: string; status: string; lastActiveAt: Date | null };

/** Every AI agent (organization agents and super admins' platform agents), newest first. Read with bypass_rls: agents are per organization. */
async function loadAgents(query: string): Promise<AgentRow[]> {
  const rows = await platformTx((tx) =>
    tx.aiAgent.findMany({
      where: query ? { name: { contains: query, mode: "insensitive" } } : undefined,
      select: { id: true, userId: true, name: true, platform: true, scope: true, organizationId: true, ownerUserId: true, pausedAt: true, removedAt: true, lastActiveAt: true },
      orderBy: { createdAt: "desc" },
      take: 500,
    }),
  );
  const [orgs, owners] = await Promise.all([
    rawPrisma().organization.findMany({ where: { id: { in: [...new Set(rows.map((row) => row.organizationId))] } }, select: { id: true, name: true } }),
    rawPrisma().user.findMany({ where: { id: { in: [...new Set(rows.map((row) => row.ownerUserId))] } }, select: { id: true, name: true, email: true } }),
  ]);
  const orgName = new Map(orgs.map((org) => [org.id, org.name]));
  const ownerName = new Map(owners.map((owner) => [owner.id, owner.name?.trim() || owner.email]));
  return rows.map((row) => ({
    id: row.id,
    userId: row.userId,
    name: row.name,
    platform: agentPlatformLabel(row.platform),
    scope: row.scope,
    organization: row.scope === "platform" ? "Platform console" : orgName.get(row.organizationId) ?? "—",
    owner: ownerName.get(row.ownerUserId) ?? "—",
    status: row.removedAt ? "Removed" : row.pausedAt ? "Paused" : "Active",
    lastActiveAt: row.lastActiveAt,
  }));
}

function AgentsTable({ agents, query }: { agents: AgentRow[]; query: string }) {
  return (
    <div>
      <form method="get" action="/users" className="mb-3 flex flex-wrap gap-2">
        <input type="hidden" name="tab" value="agents" />
        <input name="q" defaultValue={query} placeholder="Search agents by name" aria-label="Search agents" className="pc-control w-full sm:max-w-xs" />
        <button type="submit" className="inline-flex min-h-11 items-center rounded-md border border-line bg-white px-3 text-sm font-semibold">Search</button>
      </form>
      {agents.length === 0 ? (
        <p className="rounded-lg border border-line bg-white p-4 text-sm">{query ? "No agents match." : "No AI agents yet."}</p>
      ) : (
        <TableScroll>
          <table className="w-full min-w-[40rem] text-sm">
            <thead className="text-left text-xs uppercase tracking-wide text-muted">
              <tr>
                <th scope="col" className="px-3 py-2 font-semibold">Agent</th>
                <th scope="col" className="px-2 py-2 font-semibold">Organization</th>
                <th scope="col" className="px-2 py-2 font-semibold">Owner</th>
                <th scope="col" className="px-2 py-2 font-semibold">Last active</th>
                <th scope="col" className="px-2 py-2 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line bg-white">
              {agents.map((agent) => (
                <tr key={agent.id}>
                  <td className="px-3 py-2">
                    <Link href={`/users/${agent.userId}`} className="font-semibold text-accent">{agent.name}</Link>
                    <span className="block text-xs text-muted">{agent.platform}</span>
                  </td>
                  <td className="px-2 py-2">{agent.organization}</td>
                  <td className="px-2 py-2">{agent.owner}</td>
                  <td className="whitespace-nowrap px-2 py-2 text-muted">{agent.lastActiveAt ? agent.lastActiveAt.toISOString().slice(0, 10) : "Never"}</td>
                  <td className="px-2 py-2">{agent.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      )}
    </div>
  );
}
