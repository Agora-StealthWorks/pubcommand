import { PLATFORM_PERMISSIONS, PLATFORM_STAFF_MANAGER_EMAIL, canManagePlatformStaff, platformCan } from "@pubcommand/core";
import { rawPrisma, type Prisma } from "@pubcommand/db";
import { UsersList, type UserListRow } from "@/components/users-console";
import { Denied, Flash, PageHeader } from "@/components/ui";
import { readSession, readStaff } from "@/lib/auth";
import { inviteStaff, saveUserStaff } from "@/server/platform-actions";

export const metadata = { title: "Users" };

/** Admin → Users: every account and every staff member in one table (the old Staff page lives here as "Staff only"). */
export default async function PlatformUsersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; staff?: string; disabled?: string; error?: string; notice?: string }>;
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

  const and: Prisma.UserWhereInput[] = [];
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
  if (disabledOnly) and.push({ OR: [{ disabledAt: { not: null } }, { deletedAt: { not: null } }] });

  const users = await rawPrisma().user.findMany({
    where: and.length ? { AND: and } : undefined,
    include: {
      staff: true,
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
  const rows: UserListRow[] = users.map((user) => {
    const activeStaff = user.staff && !user.staff.disabledAt ? user.staff : null;
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      disabled: Boolean(user.disabledAt),
      deleted: Boolean(user.deletedAt),
      staffRole: activeStaff?.role ?? null,
      staffTotp: activeStaff ? (activeStaff.totpConfirmedAt ? "enrolled" : "pending") : null,
      organizations: user.memberships.map((membership) => membership.organization.name),
      orgRoles: [...new Set(user.memberships.map((membership) => membership.role.name))],
      lastActiveAt: user.sessions[0]?.lastActiveAt.toISOString() ?? null,
      createdAt: user.createdAt.toISOString(),
    };
  });
  return (
    <div>
      <PageHeader
        title="Users"
        description={`Every account, including PubCommand staff. Open one to edit the profile, memberships, password, 2FA or staff access. Only ${PLATFORM_STAFF_MANAGER_EMAIL} can add staff or change staff roles; every staff member must enroll 2FA before the console opens.`}
      />
      <Flash error={params.error} notice={params.notice} />
      <UsersList
        users={rows}
        filter={{ query, staffOnly: onlyStaff, disabledOnly }}
        viewerId={auth.user.id}
        canManageStaff={canManageStaff}
        actions={canManageStaff ? { saveStaff: saveUserStaff, inviteStaff } : undefined}
      />
      {users.length === 500 ? <p className="mt-2 text-xs text-muted">Showing the first 500. Search to narrow the list.</p> : null}
    </div>
  );
}
